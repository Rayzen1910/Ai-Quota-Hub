import {
  insertQuotaSnapshotStmt,
  type ProviderRow,
  type QuotaSnapshotRow,
  toQuotaSnapshotPublic,
} from './db.ts';
import { decryptApiKey } from './crypto.ts';
import { isSafeUpstreamUrl } from './validators.ts';
import type { PollResult } from '../src/types/quota.ts';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface QuotaConfig {
  endpoint?: string;
  limit_path?: string;
  used_path?: string;
  remaining_path?: string;
  reset_at_path?: string;
  remaining_tokens_header?: string;
  limit_tokens_header?: string;
  used_tokens_header?: string;
  remaining_requests_header?: string;
  limit_requests_header?: string;
  reset_at_header?: string;
  reset_schedule?: string;
  unit?: 'tokens' | 'requests' | 'usd';
  poll_interval_sec?: number;
}

export function parseQuotaConfig(raw: string | null | undefined): QuotaConfig {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as QuotaConfig;
  } catch {
    return {};
  }
}

export function getByJsonPath(input: unknown, dotPath: string | undefined): unknown {
  if (!dotPath || input === null || input === undefined) return undefined;
  const segments = dotPath.split('.').map((s) => s.trim()).filter(Boolean);
  let current: unknown = input;

  for (const segment of segments) {
    if (FORBIDDEN_KEYS.has(segment)) return undefined;
    if (current === null || typeof current !== 'object') return undefined;
    const record = current as Record<string, unknown>;
    if (!Object.prototype.hasOwnProperty.call(record, segment)) return undefined;
    current = record[segment];
  }
  return current;
}

function toFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[$,\s]/g, '');
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function parseResetAtIso(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === 'string') {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
    // Handle short duration formats like "14m30s", "2m", "45s"
    const match = val.trim().match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/i);
    if (match && (match[1] || match[2] || match[3])) {
      const hours = Number(match[1] ?? 0);
      const mins = Number(match[2] ?? 0);
      const secs = Number(match[3] ?? 0);
      const totalMs = (hours * 3600 + mins * 60 + secs) * 1000;
      if (totalMs > 0) return new Date(Date.now() + totalMs).toISOString();
    }
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    // Unix epoch seconds or ms
    const ms = val > 10_000_000_000 ? val : val * 1000;
    return new Date(ms).toISOString();
  }
  return null;
}

export function getQuotaUnit(provider: ProviderRow): 'tokens' | 'requests' | 'usd' | 'unknown' {
  const cfg = parseQuotaConfig(provider.quota_config_json);
  if (cfg.unit === 'tokens' || cfg.unit === 'requests' || cfg.unit === 'usd') {
    return cfg.unit;
  }
  if (provider.manual_limit_tokens !== null && provider.manual_limit_tokens > 0) return 'tokens';
  if (provider.manual_limit_rpd !== null && provider.manual_limit_rpd > 0) return 'requests';
  return 'unknown';
}

export function computeResetBoundaryIso(provider: ProviderRow): string {
  const cfg = parseQuotaConfig(provider.quota_config_json);
  const schedule = (cfg.reset_schedule ?? 'UTC 00:00').toLowerCase();
  const now = new Date();

  if (schedule.includes('monthly')) {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0)).toISOString();
  }
  if (schedule.includes('local')) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start.toISOString();
  }
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)).toISOString();
}

export function captureHeaderQuotaSnapshot(
  provider: ProviderRow,
  headers: Headers,
): boolean {
  if (provider.monitor_mode !== 'header_track') return false;
  const cfg = parseQuotaConfig(provider.quota_config_json);

  const readHeader = (name: string | undefined): string | null => {
    if (!name) return null;
    return headers.get(name.toLowerCase());
  };

  const remRaw =
    readHeader(cfg.remaining_tokens_header) ?? readHeader(cfg.remaining_requests_header);
  const limitRaw =
    readHeader(cfg.limit_tokens_header) ?? readHeader(cfg.limit_requests_header);
  const usedRaw = readHeader(cfg.used_tokens_header);
  const resetRaw = readHeader(cfg.reset_at_header);

  let quotaRemaining = toFiniteNumber(remRaw);
  let quotaLimit = toFiniteNumber(limitRaw);
  let quotaUsed = toFiniteNumber(usedRaw);

  if (quotaRemaining === null && quotaLimit === null && quotaUsed === null) {
    return false;
  }

  if (quotaUsed === null && quotaLimit !== null && quotaRemaining !== null) {
    quotaUsed = Math.max(0, quotaLimit - quotaRemaining);
  }
  if (quotaRemaining === null && quotaLimit !== null && quotaUsed !== null) {
    quotaRemaining = Math.max(0, quotaLimit - quotaUsed);
  }

  const rawSummary: Record<string, string | null> = {};
  if (cfg.remaining_tokens_header) rawSummary[cfg.remaining_tokens_header] = readHeader(cfg.remaining_tokens_header);
  if (cfg.limit_tokens_header) rawSummary[cfg.limit_tokens_header] = readHeader(cfg.limit_tokens_header);
  if (cfg.used_tokens_header) rawSummary[cfg.used_tokens_header] = readHeader(cfg.used_tokens_header);
  if (cfg.reset_at_header) rawSummary[cfg.reset_at_header] = readHeader(cfg.reset_at_header);
  if (cfg.remaining_requests_header) rawSummary[cfg.remaining_requests_header] = readHeader(cfg.remaining_requests_header);
  if (cfg.limit_requests_header) rawSummary[cfg.limit_requests_header] = readHeader(cfg.limit_requests_header);

  // Store integer values for tokens/requests (scaled to integer cents? No, header values are counts)
  insertQuotaSnapshotStmt.run({
    provider_id: provider.id,
    source: 'header_track',
    quota_limit: quotaLimit !== null ? Math.round(quotaLimit) : null,
    quota_used: quotaUsed !== null ? Math.round(quotaUsed) : null,
    quota_remaining: quotaRemaining !== null ? Math.round(quotaRemaining) : null,
    reset_at: parseResetAtIso(resetRaw),
    raw_json: JSON.stringify(rawSummary),
    recorded_at: new Date().toISOString(),
  });

  return true;
}

export async function pollProviderQuota(provider: ProviderRow): Promise<PollResult> {
  if (provider.monitor_mode !== 'api_poll') {
    return {
      ok: false,
      provider_id: provider.id,
      slug: provider.slug,
      snapshot: null,
      message: 'Provider is not configured for api_poll mode',
    };
  }

  const apiKey = decryptApiKey(provider.api_key_enc);
  if (!apiKey) {
    return {
      ok: false,
      provider_id: provider.id,
      slug: provider.slug,
      snapshot: null,
      message: 'No API key configured (or decryption key changed)',
    };
  }

  const cfg = parseQuotaConfig(provider.quota_config_json);
  const targetUrl = cfg.endpoint?.trim() || provider.status_url?.trim();
  if (!targetUrl) {
    return {
      ok: false,
      provider_id: provider.id,
      slug: provider.slug,
      snapshot: null,
      message: 'Missing "endpoint" in quota_config_json',
    };
  }

  const urlCheck = isSafeUpstreamUrl(targetUrl);
  if (!urlCheck.ok) {
    return {
      ok: false,
      provider_id: provider.id,
      slug: provider.slug,
      snapshot: null,
      message: urlCheck.reason,
    };
  }

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(urlCheck.url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        ok: false,
        provider_id: provider.id,
        slug: provider.slug,
        snapshot: null,
        message: `Upstream returned HTTP ${response.status}`,
      };
    }

    const payload: unknown = await response.json();
    const isUsd = cfg.unit === 'usd';
    const scale = isUsd ? 10000 : 1; // Store USD with 4-decimal micro-dollar integer precision in SQLite INTEGER columns

    let quotaLimit = toFiniteNumber(getByJsonPath(payload, cfg.limit_path));
    let quotaUsed = toFiniteNumber(getByJsonPath(payload, cfg.used_path));
    let quotaRemaining = toFiniteNumber(getByJsonPath(payload, cfg.remaining_path));
    const resetAt = parseResetAtIso(getByJsonPath(payload, cfg.reset_at_path));

    if (quotaUsed === null && quotaLimit !== null && quotaRemaining !== null) {
      quotaUsed = Math.max(0, quotaLimit - quotaRemaining);
    }
    if (quotaRemaining === null && quotaLimit !== null && quotaUsed !== null) {
      quotaRemaining = Math.max(0, quotaLimit - quotaUsed);
    }

    const scaledLimit = quotaLimit !== null ? Math.round(quotaLimit * scale) : null;
    const scaledUsed = quotaUsed !== null ? Math.round(quotaUsed * scale) : null;
    const scaledRemaining = quotaRemaining !== null ? Math.round(quotaRemaining * scale) : null;

    const recordedAt = new Date().toISOString();
    const rawJsonStr = JSON.stringify({
      unit: cfg.unit ?? 'tokens',
      scale,
      data: payload,
    }).slice(0, 4000);

    const info = insertQuotaSnapshotStmt.run({
      provider_id: provider.id,
      source: 'api_poll',
      quota_limit: scaledLimit,
      quota_used: scaledUsed,
      quota_remaining: scaledRemaining,
      reset_at: resetAt,
      raw_json: rawJsonStr,
      recorded_at: recordedAt,
    });

    const row: QuotaSnapshotRow = {
      id: Number(info.lastInsertRowid),
      provider_id: provider.id,
      source: 'api_poll',
      quota_limit: scaledLimit,
      quota_used: scaledUsed,
      quota_remaining: scaledRemaining,
      reset_at: resetAt,
      raw_json: rawJsonStr,
      recorded_at: recordedAt,
    };

    return {
      ok: true,
      provider_id: provider.id,
      slug: provider.slug,
      snapshot: toQuotaSnapshotPublic(row),
      message: 'Quota snapshot updated',
    };
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'Poll request timed out after 15s'
        : err instanceof Error
          ? err.message
          : 'Failed to poll quota endpoint';
    return {
      ok: false,
      provider_id: provider.id,
      slug: provider.slug,
      snapshot: null,
      message,
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}

export function decodeSnapshotValues(
  row: QuotaSnapshotRow | undefined,
  unit: 'tokens' | 'requests' | 'usd' | 'unknown',
): { limit: number | null; used: number | null; remaining: number | null; resetAt: string | null } {
  if (!row) {
    return { limit: null, used: null, remaining: null, resetAt: null };
  }
  let scale = 1;
  if (unit === 'usd' && row.raw_json) {
    try {
      const parsed = JSON.parse(row.raw_json) as { scale?: unknown };
      if (typeof parsed.scale === 'number' && parsed.scale > 0) {
        scale = parsed.scale;
      }
    } catch {
      scale = 1;
    }
  }
  return {
    limit: row.quota_limit !== null ? row.quota_limit / scale : null,
    used: row.quota_used !== null ? row.quota_used / scale : null,
    remaining: row.quota_remaining !== null ? row.quota_remaining / scale : null,
    resetAt: row.reset_at,
  };
}
