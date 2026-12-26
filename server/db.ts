import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { SQLITE_DB_PATH } from './env.ts';
import type { MonitorMode, ProviderPublic, QuotaSnapshotPublic, RequestLogEntry } from '../src/types/quota.ts';

export interface ProviderRow {
  id: number;
  slug: string;
  name: string;
  base_url: string;
  api_key_enc: string | null;
  api_key_hint: string | null;
  default_model: string | null;
  monitor_mode: MonitorMode;
  quota_config_json: string | null;
  status_url: string | null;
  manual_limit_tokens: number | null;
  manual_limit_rpd: number | null;
  manual_limit_rpm: number | null;
  max_concurrent: number;
  timeout_sec: number;
  priority: number;
  ref_input_cost_per_m: number;
  ref_output_cost_per_m: number;
  is_enabled: number;
  created_at: string;
  updated_at: string;
}

export interface QuotaSnapshotRow {
  id: number;
  provider_id: number;
  source: 'api_poll' | 'header_track' | 'manual_baseline';
  quota_limit: number | null;
  quota_used: number | null;
  quota_remaining: number | null;
  reset_at: string | null;
  raw_json: string | null;
  recorded_at: string;
}

export interface RequestLogRow {
  id: number;
  provider_id: number;
  provider_name: string;
  provider_slug: string;
  model: string | null;
  endpoint: string | null;
  status_code: number;
  is_stream: number;
  prompt_tokens: number;
  completion_tokens: number;
  ttft_ms: number | null;
  duration_ms: number | null;
  tok_per_sec: number | null;
  error_code: string | null;
  created_at: string;
}

const dbDir = path.dirname(SQLITE_DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const db = new Database(SQLITE_DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize PRD schema
db.exec(`
  CREATE TABLE IF NOT EXISTS providers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    base_url TEXT NOT NULL,
    api_key_enc TEXT,
    api_key_hint TEXT,
    default_model TEXT,
    monitor_mode TEXT NOT NULL CHECK(monitor_mode IN ('api_poll', 'header_track', 'usage_local')),
    quota_config_json TEXT,
    status_url TEXT,
    manual_limit_tokens INTEGER,
    manual_limit_rpd INTEGER,
    manual_limit_rpm INTEGER,
    max_concurrent INTEGER NOT NULL DEFAULT 5,
    timeout_sec INTEGER NOT NULL DEFAULT 120,
    priority INTEGER NOT NULL DEFAULT 100,
    ref_input_cost_per_m REAL NOT NULL DEFAULT 0.15,
    ref_output_cost_per_m REAL NOT NULL DEFAULT 0.60,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS quota_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    source TEXT NOT NULL CHECK(source IN ('api_poll', 'header_track', 'manual_baseline')),
    quota_limit INTEGER,
    quota_used INTEGER,
    quota_remaining INTEGER,
    reset_at TEXT,
    raw_json TEXT,
    recorded_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS request_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_id INTEGER NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    model TEXT,
    endpoint TEXT,
    status_code INTEGER NOT NULL,
    is_stream INTEGER NOT NULL DEFAULT 0,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    ttft_ms INTEGER,
    duration_ms INTEGER,
    tok_per_sec REAL,
    error_code TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_logs_provider_created
    ON request_logs(provider_id, created_at DESC);

  CREATE INDEX IF NOT EXISTS idx_snapshots_provider_recorded
    ON quota_snapshots(provider_id, recorded_at DESC);
`);

// Idempotent seed of the 7 initial providers from PRD Section 3.7 (no API keys)
const seedStmt = db.prepare(`
  INSERT OR IGNORE INTO providers (
    slug, name, base_url, api_key_enc, api_key_hint, default_model,
    monitor_mode, quota_config_json, status_url,
    manual_limit_tokens, manual_limit_rpd, manual_limit_rpm,
    max_concurrent, timeout_sec, priority,
    ref_input_cost_per_m, ref_output_cost_per_m,
    is_enabled, created_at, updated_at
  ) VALUES (
    @slug, @name, @base_url, NULL, NULL, @default_model,
    @monitor_mode, @quota_config_json, @status_url,
    @manual_limit_tokens, @manual_limit_rpd, @manual_limit_rpm,
    @max_concurrent, @timeout_sec, @priority,
    @ref_input_cost_per_m, @ref_output_cost_per_m,
    @is_enabled, @created_at, @updated_at
  )
`);

const nowIso = new Date().toISOString();

const initialProviders = [
  {
    slug: '100milionseek',
    name: '100milionseek',
    base_url: 'https://api.100milionseek.com/v1',
    default_model: 'deepseek-v4.1-flash-free',
    monitor_mode: 'header_track',
    quota_config_json: JSON.stringify(
      {
        remaining_tokens_header: 'x-quota-remaining',
        limit_tokens_header: 'x-quota-limit',
        used_tokens_header: 'x-quota-used',
        reset_at_header: 'x-quota-reset',
        reset_schedule: 'UTC 00:00',
        unit: 'tokens',
      },
      null,
      2,
    ),
    status_url: null,
    manual_limit_tokens: null,
    manual_limit_rpd: null,
    manual_limit_rpm: null,
    max_concurrent: 5,
    timeout_sec: 600,
    priority: 1,
    ref_input_cost_per_m: 0.15,
    ref_output_cost_per_m: 0.6,
    is_enabled: 1,
  },
  {
    slug: 'coarena',
    name: 'CoArena',
    base_url: 'https://api.coarena.ai/v1',
    default_model: null,
    monitor_mode: 'api_poll',
    quota_config_json: JSON.stringify(
      {
        endpoint: 'https://api.coarena.ai/api/v1/limits',
        limit_path: 'limit',
        used_path: 'usage',
        remaining_path: 'remaining',
        reset_at_path: 'reset_at',
        reset_schedule: 'UTC 00:00',
        unit: 'tokens',
      },
      null,
      2,
    ),
    status_url: null,
    manual_limit_tokens: null,
    manual_limit_rpd: null,
    manual_limit_rpm: null,
    max_concurrent: 2,
    timeout_sec: 180,
    priority: 2,
    ref_input_cost_per_m: 0.15,
    ref_output_cost_per_m: 0.6,
    is_enabled: 1,
  },
  {
    slug: 'openrouter',
    name: 'OpenRouter',
    base_url: 'https://openrouter.ai/api/v1',
    default_model: 'openrouter/auto',
    monitor_mode: 'api_poll',
    quota_config_json: JSON.stringify(
      {
        endpoint: 'https://openrouter.ai/api/v1/key',
        limit_path: 'data.limit',
        used_path: 'data.usage',
        remaining_path: 'data.limit_remaining',
        reset_schedule: 'Monthly',
        unit: 'usd',
      },
      null,
      2,
    ),
    status_url: null,
    manual_limit_tokens: null,
    manual_limit_rpd: null,
    manual_limit_rpm: null,
    max_concurrent: 5,
    timeout_sec: 120,
    priority: 3,
    ref_input_cost_per_m: 0.15,
    ref_output_cost_per_m: 0.6,
    is_enabled: 1,
  },
  {
    slug: 'groq',
    name: 'Groq',
    base_url: 'https://api.groq.com/openai/v1',
    default_model: 'openai/gpt-oss-120b',
    monitor_mode: 'header_track',
    quota_config_json: JSON.stringify(
      {
        remaining_tokens_header: 'x-ratelimit-remaining-tokens',
        limit_tokens_header: 'x-ratelimit-limit-tokens',
        reset_at_header: 'x-ratelimit-reset-tokens',
        remaining_requests_header: 'x-ratelimit-remaining-requests',
        limit_requests_header: 'x-ratelimit-limit-requests',
        reset_schedule: 'UTC 00:00',
        unit: 'tokens',
      },
      null,
      2,
    ),
    status_url: null,
    manual_limit_tokens: null,
    manual_limit_rpd: null,
    manual_limit_rpm: 10,
    max_concurrent: 3,
    timeout_sec: 120,
    priority: 4,
    ref_input_cost_per_m: 0.15,
    ref_output_cost_per_m: 0.6,
    is_enabled: 1,
  },
  {
    slug: 'google-ai-studio',
    name: 'Google AI Studio',
    base_url: 'https://generativelanguage.googleapis.com/v1beta/openai',
    default_model: 'gemini-2.5-flash',
    monitor_mode: 'usage_local',
    quota_config_json: JSON.stringify(
      {
        reset_schedule: 'UTC 00:00',
        unit: 'tokens',
      },
      null,
      2,
    ),
    status_url: null,
    manual_limit_tokens: null,
    manual_limit_rpd: 1500,
    manual_limit_rpm: 15,
    max_concurrent: 4,
    timeout_sec: 120,
    priority: 5,
    ref_input_cost_per_m: 0.15,
    ref_output_cost_per_m: 0.6,
    is_enabled: 1,
  },
  {
    slug: 'nvidia-nim',
    name: 'NVIDIA NIM',
    base_url: 'https://integrate.api.nvidia.com/v1',
    default_model: 'moonshotai/kimi-k3.1-pro',
    monitor_mode: 'usage_local',
    quota_config_json: JSON.stringify(
      {
        reset_schedule: 'UTC 00:00',
        unit: 'tokens',
      },
      null,
      2,
    ),
    status_url: null,
    manual_limit_tokens: null,
    manual_limit_rpd: null,
    manual_limit_rpm: 40,
    max_concurrent: 3,
    timeout_sec: 180,
    priority: 6,
    ref_input_cost_per_m: 0.15,
    ref_output_cost_per_m: 0.6,
    is_enabled: 1,
  },
  {
    slug: 'freeai',
    name: 'FreeAI.com',
    base_url: 'https://api.freeai.com/v1',
    default_model: 'auto/coding:free',
    monitor_mode: 'usage_local',
    quota_config_json: JSON.stringify(
      {
        reset_schedule: 'UTC 00:00',
        unit: 'tokens',
      },
      null,
      2,
    ),
    status_url: null,
    manual_limit_tokens: null,
    manual_limit_rpd: null,
    manual_limit_rpm: null,
    max_concurrent: 3,
    timeout_sec: 120,
    priority: 7,
    ref_input_cost_per_m: 0.15,
    ref_output_cost_per_m: 0.6,
    is_enabled: 1,
  },
];

const seedTransaction = db.transaction(() => {
  for (const p of initialProviders) {
    seedStmt.run({
      ...p,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }
});
seedTransaction();

// Prepared statements for safe parameterized queries
export const listProvidersStmt = db.prepare<[], ProviderRow>(
  `SELECT * FROM providers ORDER BY priority ASC, id ASC`,
);

export const getProviderByIdStmt = db.prepare<[number], ProviderRow>(
  `SELECT * FROM providers WHERE id = ?`,
);

export const getProviderBySlugStmt = db.prepare<[string], ProviderRow>(
  `SELECT * FROM providers WHERE slug = ?`,
);

export const listEnabledFailoverProvidersStmt = db.prepare<[], ProviderRow>(
  `SELECT * FROM providers WHERE is_enabled = 1 AND api_key_enc IS NOT NULL AND api_key_enc != '' ORDER BY priority ASC, id ASC`,
);

export const insertProviderStmt = db.prepare(`
  INSERT INTO providers (
    slug, name, base_url, api_key_enc, api_key_hint, default_model,
    monitor_mode, quota_config_json, status_url,
    manual_limit_tokens, manual_limit_rpd, manual_limit_rpm,
    max_concurrent, timeout_sec, priority,
    ref_input_cost_per_m, ref_output_cost_per_m,
    is_enabled, created_at, updated_at
  ) VALUES (
    @slug, @name, @base_url, @api_key_enc, @api_key_hint, @default_model,
    @monitor_mode, @quota_config_json, @status_url,
    @manual_limit_tokens, @manual_limit_rpd, @manual_limit_rpm,
    @max_concurrent, @timeout_sec, @priority,
    @ref_input_cost_per_m, @ref_output_cost_per_m,
    @is_enabled, @created_at, @updated_at
  )
`);

export const updateProviderStmt = db.prepare(`
  UPDATE providers SET
    slug = @slug,
    name = @name,
    base_url = @base_url,
    api_key_enc = @api_key_enc,
    api_key_hint = @api_key_hint,
    default_model = @default_model,
    monitor_mode = @monitor_mode,
    quota_config_json = @quota_config_json,
    status_url = @status_url,
    manual_limit_tokens = @manual_limit_tokens,
    manual_limit_rpd = @manual_limit_rpd,
    manual_limit_rpm = @manual_limit_rpm,
    max_concurrent = @max_concurrent,
    timeout_sec = @timeout_sec,
    priority = @priority,
    ref_input_cost_per_m = @ref_input_cost_per_m,
    ref_output_cost_per_m = @ref_output_cost_per_m,
    is_enabled = @is_enabled,
    updated_at = @updated_at
  WHERE id = @id
`);

export const toggleProviderStmt = db.prepare(`
  UPDATE providers SET is_enabled = ?, updated_at = ? WHERE id = ?
`);

export const deleteProviderStmt = db.prepare(`
  DELETE FROM providers WHERE id = ?
`);

export const insertQuotaSnapshotStmt = db.prepare(`
  INSERT INTO quota_snapshots (
    provider_id, source, quota_limit, quota_used, quota_remaining,
    reset_at, raw_json, recorded_at
  ) VALUES (
    @provider_id, @source, @quota_limit, @quota_used, @quota_remaining,
    @reset_at, @raw_json, @recorded_at
  )
`);

export const getLatestSnapshotByProviderStmt = db.prepare<[number], QuotaSnapshotRow>(
  `SELECT * FROM quota_snapshots WHERE provider_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1`,
);

export const insertRequestLogStmt = db.prepare(`
  INSERT INTO request_logs (
    provider_id, model, endpoint, status_code, is_stream,
    prompt_tokens, completion_tokens, ttft_ms, duration_ms,
    tok_per_sec, error_code, created_at
  ) VALUES (
    @provider_id, @model, @endpoint, @status_code, @is_stream,
    @prompt_tokens, @completion_tokens, @ttft_ms, @duration_ms,
    @tok_per_sec, @error_code, @created_at
  )
`);

export function toQuotaSnapshotPublic(row: QuotaSnapshotRow): QuotaSnapshotPublic {
  return {
    id: row.id,
    provider_id: row.provider_id,
    source: row.source,
    quota_limit: row.quota_limit,
    quota_used: row.quota_used,
    quota_remaining: row.quota_remaining,
    reset_at: row.reset_at,
    recorded_at: row.recorded_at,
  };
}

export function toRequestLogEntry(row: RequestLogRow): RequestLogEntry {
  return {
    id: row.id,
    provider_id: row.provider_id,
    provider_name: row.provider_name,
    provider_slug: row.provider_slug,
    model: row.model,
    endpoint: row.endpoint,
    status_code: row.status_code,
    is_stream: row.is_stream === 1,
    prompt_tokens: row.prompt_tokens,
    completion_tokens: row.completion_tokens,
    ttft_ms: row.ttft_ms,
    duration_ms: row.duration_ms,
    tok_per_sec: row.tok_per_sec,
    error_code: row.error_code,
    created_at: row.created_at,
  };
}

export function toProviderPublic(
  row: ProviderRow,
  runtime: { running_now: number; cooldown_remaining_sec: number; recent_429?: boolean },
): ProviderPublic {
  const hasApiKey = Boolean(row.api_key_enc && row.api_key_enc.length > 0);
  const isEnabled = row.is_enabled === 1;

  let status: ProviderPublic['status'] = 'online';
  if (!hasApiKey) {
    status = 'no_key';
  } else if (!isEnabled) {
    status = 'disabled';
  } else if (runtime.cooldown_remaining_sec > 0) {
    status = 'cooldown';
  } else if (runtime.recent_429) {
    status = 'rate_limited';
  }

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    base_url: row.base_url,
    has_api_key: hasApiKey,
    api_key_hint: row.api_key_hint,
    default_model: row.default_model,
    monitor_mode: row.monitor_mode,
    quota_config_json: row.quota_config_json,
    status_url: row.status_url,
    manual_limit_tokens: row.manual_limit_tokens,
    manual_limit_rpd: row.manual_limit_rpd,
    manual_limit_rpm: row.manual_limit_rpm,
    max_concurrent: row.max_concurrent,
    timeout_sec: row.timeout_sec,
    priority: row.priority,
    ref_input_cost_per_m: row.ref_input_cost_per_m,
    ref_output_cost_per_m: row.ref_output_cost_per_m,
    is_enabled: isEnabled,
    created_at: row.created_at,
    updated_at: row.updated_at,
    status,
    cooldown_remaining_sec: runtime.cooldown_remaining_sec,
    running_now: runtime.running_now,
  };
}
