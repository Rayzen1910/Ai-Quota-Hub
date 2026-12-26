import {
  db,
  getLatestSnapshotByProviderStmt,
  listProvidersStmt,
  toProviderPublic,
} from './db.ts';
import { ENCRYPTION_KEY_CONFIGURED } from './env.ts';
import { getCooldownRemainingSec, getRunningCount } from './failover.ts';
import {
  computeResetBoundaryIso,
  decodeSnapshotValues,
  getQuotaUnit,
  parseQuotaConfig,
} from './quota-parsers.ts';
import type { OverviewProviderCard, OverviewResponse, TrendBucket } from '../src/types/quota.ts';

interface TodayAggRow {
  requests: number;
  ok_requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  errors_429: number;
  avg_ttft_ms: number | null;
  avg_tok_per_sec: number | null;
}

interface CostRow {
  prompt_tokens: number;
  completion_tokens: number;
  ref_input_cost_per_m: number;
  ref_output_cost_per_m: number;
}

interface LocalUsageRow {
  requests: number;
  total_tokens: number;
}

interface BucketRow {
  bucket: string;
  prompt_tokens: number;
  completion_tokens: number;
  requests: number;
  errors_429: number;
}

const providerTodayAggStmt = db.prepare<[number, string], TodayAggRow>(`
  SELECT
    COUNT(*) AS requests,
    SUM(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END) AS ok_requests,
    COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
    COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
    SUM(CASE WHEN status_code = 429 THEN 1 ELSE 0 END) AS errors_429,
    AVG(CASE WHEN ttft_ms IS NOT NULL AND status_code >= 200 AND status_code < 300 THEN ttft_ms END) AS avg_ttft_ms,
    AVG(CASE WHEN tok_per_sec IS NOT NULL AND status_code >= 200 AND status_code < 300 THEN tok_per_sec END) AS avg_tok_per_sec
  FROM request_logs
  WHERE provider_id = ? AND created_at >= ?
`);

const globalTodayAggStmt = db.prepare<[string], TodayAggRow>(`
  SELECT
    COUNT(*) AS requests,
    SUM(CASE WHEN status_code >= 200 AND status_code < 300 THEN 1 ELSE 0 END) AS ok_requests,
    COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
    COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
    SUM(CASE WHEN status_code = 429 THEN 1 ELSE 0 END) AS errors_429,
    AVG(CASE WHEN ttft_ms IS NOT NULL AND status_code >= 200 AND status_code < 300 THEN ttft_ms END) AS avg_ttft_ms,
    AVG(CASE WHEN tok_per_sec IS NOT NULL AND status_code >= 200 AND status_code < 300 THEN tok_per_sec END) AS avg_tok_per_sec
  FROM request_logs
  WHERE created_at >= ?
`);

const savedCostStmt = db.prepare<[], CostRow>(`
  SELECT
    COALESCE(SUM(rl.prompt_tokens), 0) AS prompt_tokens,
    COALESCE(SUM(rl.completion_tokens), 0) AS completion_tokens,
    p.ref_input_cost_per_m,
    p.ref_output_cost_per_m
  FROM request_logs rl
  INNER JOIN providers p ON p.id = rl.provider_id
  WHERE rl.status_code >= 200 AND rl.status_code < 300
  GROUP BY p.id
`);

const localUsageSinceStmt = db.prepare<[number, string], LocalUsageRow>(`
  SELECT
    COUNT(*) AS requests,
    COALESCE(SUM(prompt_tokens + completion_tokens), 0) AS total_tokens
  FROM request_logs
  WHERE provider_id = ? AND created_at >= ?
`);

const trend24hStmt = db.prepare<[string], BucketRow>(`
  SELECT
    strftime('%Y-%m-%dT%H:00', created_at) AS bucket,
    COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
    COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
    COUNT(*) AS requests,
    SUM(CASE WHEN status_code = 429 THEN 1 ELSE 0 END) AS errors_429
  FROM request_logs
  WHERE created_at >= ?
  GROUP BY bucket
  ORDER BY bucket ASC
`);

const trend7dStmt = db.prepare<[string], BucketRow>(`
  SELECT
    strftime('%Y-%m-%d', created_at) AS bucket,
    COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
    COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
    COUNT(*) AS requests,
    SUM(CASE WHEN status_code = 429 THEN 1 ELSE 0 END) AS errors_429
  FROM request_logs
  WHERE created_at >= ?
  GROUP BY bucket
  ORDER BY bucket ASC
`);

function formatResetSchedule(resetAt: string | null, fallbackSchedule: string | undefined): string {
  if (resetAt) {
    const deltaSec = Math.round((Date.parse(resetAt) - Date.now()) / 1000);
    if (Number.isFinite(deltaSec) && deltaSec > 0) {
      if (deltaSec < 3600) {
        const m = Math.floor(deltaSec / 60);
        const s = deltaSec % 60;
        return m > 0 ? `Resets in ${m}m ${s}s` : `Resets in ${s}s`;
      }
      if (deltaSec < 86_400) {
        const h = Math.floor(deltaSec / 3600);
        const m = Math.floor((deltaSec % 3600) / 60);
        return `Resets in ${h}h ${m}m`;
      }
      const d = new Date(resetAt);
      return `Resets ${d.toISOString().slice(5, 10)} UTC`;
    }
  }
  return fallbackSchedule ? `Resets ${fallbackSchedule}` : 'Resets UTC 00:00';
}

function buildTrendBuckets(range: '24h' | '7d'): TrendBucket[] {
  const now = new Date();
  if (range === '24h') {
    const start = new Date(now.getTime() - 23 * 3600 * 1000);
    start.setUTCMinutes(0, 0, 0);
    const rows = trend24hStmt.all(start.toISOString());
    const map = new Map<string, BucketRow>();
    for (const r of rows) map.set(r.bucket, r);

    const buckets: TrendBucket[] = [];
    for (let i = 0; i < 24; i++) {
      const slot = new Date(start.getTime() + i * 3600 * 1000);
      const key = `${slot.toISOString().slice(0, 13)}:00`;
      const row = map.get(key);
      const promptTokens = row?.prompt_tokens ?? 0;
      const completionTokens = row?.completion_tokens ?? 0;
      buckets.push({
        label: `${String(slot.getUTCHours()).padStart(2, '0')}:00`,
        tokens: promptTokens + completionTokens,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        requests: row?.requests ?? 0,
        errors_429: row?.errors_429 ?? 0,
      });
    }
    return buckets;
  }

  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6));
  const rows = trend7dStmt.all(start.toISOString());
  const map = new Map<string, BucketRow>();
  for (const r of rows) map.set(r.bucket, r);

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const buckets: TrendBucket[] = [];
  for (let i = 0; i < 7; i++) {
    const slot = new Date(start.getTime() + i * 86_400 * 1000);
    const key = slot.toISOString().slice(0, 10);
    const row = map.get(key);
    const promptTokens = row?.prompt_tokens ?? 0;
    const completionTokens = row?.completion_tokens ?? 0;
    buckets.push({
      label: dayNames[slot.getUTCDay()],
      tokens: promptTokens + completionTokens,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      requests: row?.requests ?? 0,
      errors_429: row?.errors_429 ?? 0,
    });
  }
  return buckets;
}

export function buildOverview(range: '24h' | '7d'): OverviewResponse {
  const now = new Date();
  const startOfUtcDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();

  const globalAgg = globalTodayAggStmt.get(startOfUtcDay);
  const requestsToday = globalAgg?.requests ?? 0;
  const okToday = globalAgg?.ok_requests ?? 0;
  const failedToday = Math.max(0, requestsToday - okToday);
  const promptTokensToday = globalAgg?.prompt_tokens ?? 0;
  const completionTokensToday = globalAgg?.completion_tokens ?? 0;
  const errors429Today = globalAgg?.errors_429 ?? 0;
  const successRate =
    requestsToday > 0 ? Number(((okToday / requestsToday) * 100).toFixed(1)) : null;

  const costRows = savedCostStmt.all();
  let savedUsd = 0;
  for (const c of costRows) {
    savedUsd += (c.prompt_tokens / 1_000_000) * c.ref_input_cost_per_m;
    savedUsd += (c.completion_tokens / 1_000_000) * c.ref_output_cost_per_m;
  }

  const providerRows = listProvidersStmt.all();
  let configuredProviders = 0;
  let activeProviders = 0;

  const providerCards: OverviewProviderCard[] = providerRows.map((row) => {
    const runningNow = getRunningCount(row.id);
    const cooldownSec = getCooldownRemainingSec(row.id);
    const todayAgg = providerTodayAggStmt.get(row.id, startOfUtcDay);
    const reqToday = todayAgg?.requests ?? 0;
    const okReqToday = todayAgg?.ok_requests ?? 0;
    const err429Today = todayAgg?.errors_429 ?? 0;

    const basePublic = toProviderPublic(row, {
      running_now: runningNow,
      cooldown_remaining_sec: cooldownSec,
      recent_429: cooldownSec > 0 && err429Today > 0,
    });

    if (basePublic.has_api_key) configuredProviders += 1;
    if (basePublic.has_api_key && basePublic.is_enabled && cooldownSec === 0) activeProviders += 1;

    const cfg = parseQuotaConfig(row.quota_config_json);
    let quotaUnit = getQuotaUnit(row);
    let quotaLimit: number | null = null;
    let quotaUsed: number | null = null;
    let quotaRemaining: number | null = null;
    let resetAt: string | null = null;
    let lastSnapshotAt: string | null = null;

    if (row.monitor_mode === 'usage_local') {
      const boundaryIso = computeResetBoundaryIso(row);
      const usage = localUsageSinceStmt.get(row.id, boundaryIso);
      if (row.manual_limit_tokens !== null && row.manual_limit_tokens > 0) {
        quotaUnit = 'tokens';
        quotaLimit = row.manual_limit_tokens;
        quotaUsed = usage?.total_tokens ?? 0;
        quotaRemaining = Math.max(0, quotaLimit - quotaUsed);
      } else if (row.manual_limit_rpd !== null && row.manual_limit_rpd > 0) {
        quotaUnit = 'requests';
        quotaLimit = row.manual_limit_rpd;
        quotaUsed = usage?.requests ?? 0;
        quotaRemaining = Math.max(0, quotaLimit - quotaUsed);
      } else {
        quotaUnit = 'tokens';
        quotaUsed = usage?.total_tokens ?? 0;
      }
    } else {
      const latestSnap = getLatestSnapshotByProviderStmt.get(row.id);
      if (latestSnap) {
        const decoded = decodeSnapshotValues(latestSnap, quotaUnit);
        quotaLimit = decoded.limit;
        quotaUsed = decoded.used;
        quotaRemaining = decoded.remaining;
        resetAt = decoded.resetAt;
        lastSnapshotAt = latestSnap.recorded_at;
      }
      // Fallback to manual ceilings if no snapshot yet
      if (quotaLimit === null && row.manual_limit_tokens !== null && row.manual_limit_tokens > 0) {
        quotaLimit = row.manual_limit_tokens;
        quotaUnit = 'tokens';
      } else if (quotaLimit === null && row.manual_limit_rpd !== null && row.manual_limit_rpd > 0) {
        quotaLimit = row.manual_limit_rpd;
        quotaUnit = 'requests';
      }
    }

    let quotaPercentUsed: number | null = null;
    if (quotaLimit !== null && quotaLimit > 0 && quotaUsed !== null) {
      quotaPercentUsed = Math.min(100, Number(((quotaUsed / quotaLimit) * 100).toFixed(1)));
    } else if (quotaLimit !== null && quotaLimit > 0 && quotaRemaining !== null) {
      quotaPercentUsed = Math.min(
        100,
        Math.max(0, Number((((quotaLimit - quotaRemaining) / quotaLimit) * 100).toFixed(1))),
      );
    }

    return {
      ...basePublic,
      quota_unit: quotaUnit,
      quota_limit: quotaLimit,
      quota_used: quotaUsed,
      quota_remaining: quotaRemaining,
      quota_percent_used: quotaPercentUsed,
      reset_label: formatResetSchedule(resetAt, cfg.reset_schedule),
      avg_ttft_ms:
        todayAgg?.avg_ttft_ms !== null && todayAgg?.avg_ttft_ms !== undefined
          ? Math.round(todayAgg.avg_ttft_ms)
          : null,
      avg_tok_per_sec:
        todayAgg?.avg_tok_per_sec !== null && todayAgg?.avg_tok_per_sec !== undefined
          ? Number(todayAgg.avg_tok_per_sec.toFixed(1))
          : null,
      errors_429_today: err429Today,
      requests_today: reqToday,
      success_rate_today: reqToday > 0 ? Number(((okReqToday / reqToday) * 100).toFixed(1)) : null,
      last_snapshot_at: lastSnapshotAt,
    };
  });

  return {
    range,
    generated_at: now.toISOString(),
    encryption_key_configured: ENCRYPTION_KEY_CONFIGURED,
    kpis: {
      requests_today: requestsToday,
      ok_today: okToday,
      failed_today: failedToday,
      tokens_used_today: promptTokensToday + completionTokensToday,
      prompt_tokens_today: promptTokensToday,
      completion_tokens_today: completionTokensToday,
      success_rate: successRate,
      errors_429_today: errors429Today,
      saved_usd: Number(savedUsd.toFixed(4)),
      configured_providers: configuredProviders,
      total_providers: providerRows.length,
      active_providers: activeProviders,
    },
    trend: buildTrendBuckets(range),
    providers: providerCards,
  };
}
