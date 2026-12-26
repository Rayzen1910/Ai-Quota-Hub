export type MonitorMode = 'api_poll' | 'header_track' | 'usage_local';

export type ProviderStatusKind =
  | 'online'
  | 'cooldown'
  | 'rate_limited'
  | 'disabled'
  | 'no_key';

export interface ProviderPublic {
  id: number;
  slug: string;
  name: string;
  base_url: string;
  has_api_key: boolean;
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
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
  // Runtime computed fields
  status: ProviderStatusKind;
  cooldown_remaining_sec: number;
  running_now: number;
}

export interface ProviderFormPayload {
  name: string;
  slug: string;
  base_url: string;
  api_key?: string;
  default_model?: string | null;
  monitor_mode: MonitorMode;
  quota_config_json?: string | null;
  status_url?: string | null;
  manual_limit_tokens?: number | null;
  manual_limit_rpd?: number | null;
  manual_limit_rpm?: number | null;
  max_concurrent: number;
  timeout_sec: number;
  priority: number;
  ref_input_cost_per_m: number;
  ref_output_cost_per_m: number;
  is_enabled: boolean;
}

export interface QuotaSnapshotPublic {
  id: number;
  provider_id: number;
  source: 'api_poll' | 'header_track' | 'manual_baseline';
  quota_limit: number | null;
  quota_used: number | null;
  quota_remaining: number | null;
  reset_at: string | null;
  recorded_at: string;
}

export interface OverviewProviderCard extends ProviderPublic {
  quota_unit: 'tokens' | 'requests' | 'usd' | 'unknown';
  quota_limit: number | null;
  quota_used: number | null;
  quota_remaining: number | null;
  quota_percent_used: number | null;
  reset_label: string;
  avg_ttft_ms: number | null;
  avg_tok_per_sec: number | null;
  errors_429_today: number;
  requests_today: number;
  success_rate_today: number | null;
  last_snapshot_at: string | null;
}

export interface TrendBucket {
  label: string;
  tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  requests: number;
  errors_429: number;
}

export interface OverviewResponse {
  range: '24h' | '7d';
  generated_at: string;
  encryption_key_configured: boolean;
  kpis: {
    requests_today: number;
    ok_today: number;
    failed_today: number;
    tokens_used_today: number;
    prompt_tokens_today: number;
    completion_tokens_today: number;
    success_rate: number | null;
    errors_429_today: number;
    saved_usd: number;
    configured_providers: number;
    total_providers: number;
    active_providers: number;
  };
  trend: TrendBucket[];
  providers: OverviewProviderCard[];
}

export interface RequestLogEntry {
  id: number;
  provider_id: number;
  provider_name: string;
  provider_slug: string;
  model: string | null;
  endpoint: string | null;
  status_code: number;
  is_stream: boolean;
  prompt_tokens: number;
  completion_tokens: number;
  ttft_ms: number | null;
  duration_ms: number | null;
  tok_per_sec: number | null;
  error_code: string | null;
  created_at: string;
}

export interface LogsResponse {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  items: RequestLogEntry[];
}

export interface TestConnectionResult {
  ok: boolean;
  status?: number | null;
  status_code: number | null;
  latency_ms: number;
  model_count: number | null;
  message: string;
}

export interface PollResult {
  ok: boolean;
  provider_id: number;
  slug: string;
  snapshot: QuotaSnapshotPublic | null;
  message: string;
}
