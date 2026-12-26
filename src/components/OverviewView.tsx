import { useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  PieChart,
  PiggyBank,
  Plus,
  Radar,
  RefreshCw,
} from 'lucide-react';
import type { OverviewProviderCard, OverviewResponse, ProviderPublic } from '../types/quota';
import { pollAllProviders } from '../lib/api';
import {
  formatCompactNumber,
  formatLatencyMs,
  formatQuotaAmount,
  formatSpeed,
  formatUsd,
  getProxyBaseUrl,
} from '../lib/format';
import { StatusLabel } from './StatusLabel';
import { TrendChart } from './TrendChart';

const PROVIDER_CONSOLE_URLS: Record<string, string> = {
  openrouter: 'https://openrouter.ai/settings/keys',
  groq: 'https://console.groq.com/settings/limits',
  'google-ai-studio': 'https://aistudio.google.com/app/apikey',
  'nvidia-nim': 'https://build.nvidia.com/explore/discover',
  '100milionseek': 'https://100milionseek.com',
  coarena: 'https://coarena.ai',
  freeai: 'https://freeai.com',
};

function getSafeConsoleUrl(provider: OverviewProviderCard): string | null {
  const candidate = provider.status_url?.trim() || PROVIDER_CONSOLE_URLS[provider.slug] || '';
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

interface OverviewViewProps {
  data: OverviewResponse | null;
  loading: boolean;
  range: '24h' | '7d';
  onChangeRange: (range: '24h' | '7d') => void;
  onRefresh: () => void;
  onOpenAddModal: () => void;
  onOpenEditModal: (provider: ProviderPublic) => void;
  onQuickTest: (provider: OverviewProviderCard) => void;
  testingId: number | null;
}

export function OverviewView({
  data,
  loading,
  range,
  onChangeRange,
  onRefresh,
  onOpenAddModal,
  onOpenEditModal,
  onQuickTest,
  testingId,
}: OverviewViewProps) {
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkSummary, setCheckSummary] = useState<{ ok: boolean; message: string } | null>(null);

  const handleCopy = (slug: string) => {
    const url = getProxyBaseUrl(slug);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setCopiedSlug(slug);
    window.setTimeout(() => {
      setCopiedSlug((prev) => (prev === slug ? null : prev));
    }, 1400);
  };

  const handleCheckAllLimits = async () => {
    setCheckingAll(true);
    setCheckSummary(null);
    try {
      const result = await pollAllProviders();
      setCheckSummary({
        ok: result.succeeded > 0 || result.polled_count === 0,
        message:
          result.polled_count === 0
            ? 'No enabled api_poll providers with keys to poll'
            : `Checked ${result.polled_count} limit endpoint(s) · ${result.succeeded} succeeded`,
      });
      onRefresh();
    } catch (err) {
      setCheckSummary({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to check provider limits',
      });
    } finally {
      setCheckingAll(false);
    }
  };

  const kpis = data?.kpis;
  const providers = data?.providers ?? [];

  const updatedLabel = data?.generated_at
    ? `Updated ${new Date(data.generated_at).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })}`
    : 'Loading...';

  return (
    <div className="flex flex-col gap-6">
      {/* Top Header Bar */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] leading-7 font-semibold tracking-tight text-on-surface">
            Overview
          </h1>
          <p className="text-[13px] text-on-surface-muted">
            Local proxy health and daily provider quota across configured endpoints
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center px-3 py-2 rounded-md bg-surface-card border border-border font-mono text-xs text-on-surface-muted tabular-nums whitespace-nowrap">
            {updatedLabel}
          </span>

          <button
            type="button"
            onClick={() => void handleCheckAllLimits()}
            disabled={checkingAll}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md bg-surface-elevated text-on-surface border border-border hover:border-border-strong disabled:opacity-60 transition-colors duration-100 whitespace-nowrap"
          >
            <Radar
              className={`w-3.5 h-3.5 text-emerald ${checkingAll ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="text-xs font-medium">
              {checkingAll ? 'Checking…' : 'Check All Limits'}
            </span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md bg-surface-elevated text-on-surface border border-border hover:border-border-strong disabled:opacity-60 transition-colors duration-100 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-on-surface-muted ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="text-xs font-medium">Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-primary text-on-primary hover:bg-emerald/90 transition-colors duration-100 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="text-xs font-semibold">Add Provider</span>
          </button>
        </div>
      </header>

      {/* Inline status summary after Check All Limits */}
      {checkSummary && (
        <div
          role="status"
          className={`px-4 py-2.5 rounded-lg border flex items-center justify-between gap-3 text-xs ${
            checkSummary.ok
              ? 'bg-emerald-subtle border-emerald/30 text-on-emerald-subtle'
              : 'bg-amber-subtle border-amber/30 text-on-amber-subtle'
          }`}
        >
          <span>{checkSummary.message}</span>
          <button
            type="button"
            onClick={() => setCheckSummary(null)}
            className="text-[11px] font-medium opacity-80 hover:opacity-100 whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Subtle notice if ENCRYPTION_KEY is not set */}
      {data && !data.encryption_key_configured && (
        <div className="px-4 py-3 rounded-lg bg-amber-subtle border border-amber/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <p className="text-xs text-on-amber-subtle leading-relaxed">
            Session encryption key is active because <code className="font-mono">ENCRYPTION_KEY</code>{' '}
            is not set in the server environment. Configure <code className="font-mono">ENCRYPTION_KEY</code>{' '}
            in <code className="font-mono">.env.local</code> so stored API keys persist across server restarts.
          </p>
        </div>
      )}

      {/* KPI Summary Strip (4 equal cards) */}
      <section aria-label="Daily KPI Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
        {/* KPI 1: Requests Today */}
        <article className="h-full bg-surface-card border border-border rounded-lg p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-on-surface-muted">Requests Today</h2>
            <ArrowUpDown className="w-4 h-4 text-on-surface-muted" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-mono text-[26px] leading-8 font-bold tracking-tight text-on-surface tabular-nums">
              {kpis ? formatCompactNumber(kpis.requests_today) : '—'}
            </p>
            <p className="font-mono text-xs text-on-surface-muted tabular-nums">
              {kpis ? `${kpis.ok_today} ok · ${kpis.failed_today} failed` : 'Loading...'}
            </p>
          </div>
        </article>

        {/* KPI 2: Tokens Used */}
        <article className="h-full bg-surface-card border border-border rounded-lg p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-on-surface-muted">Tokens Used</h2>
            <PieChart className="w-4 h-4 text-sky" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-mono text-[26px] leading-8 font-bold tracking-tight text-on-surface tabular-nums">
              {kpis ? formatCompactNumber(kpis.tokens_used_today) : '—'}
            </p>
            <p className="font-mono text-xs text-on-surface-muted tabular-nums">
              {kpis
                ? `${formatCompactNumber(kpis.prompt_tokens_today)} in · ${formatCompactNumber(kpis.completion_tokens_today)} out`
                : 'Loading...'}
            </p>
          </div>
        </article>

        {/* KPI 3: Success Rate */}
        <article className="h-full bg-surface-card border border-border rounded-lg p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-on-surface-muted">Success Rate</h2>
            {kpis && kpis.requests_today > 0 ? (
              <span
                className={`text-xs font-semibold ${
                  (kpis.success_rate ?? 100) >= 95
                    ? 'text-on-emerald-subtle'
                    : (kpis.success_rate ?? 100) >= 80
                      ? 'text-on-amber-subtle'
                      : 'text-on-rose-subtle'
                }`}
              >
                {(kpis.success_rate ?? 100) >= 95
                  ? 'Healthy'
                  : (kpis.success_rate ?? 100) >= 80
                    ? 'Degraded'
                    : 'Attention'}
              </span>
            ) : (
              <span className="text-xs text-on-surface-muted">No traffic</span>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-mono text-[26px] leading-8 font-bold tracking-tight text-on-surface tabular-nums">
              {kpis && kpis.success_rate !== null ? `${kpis.success_rate.toFixed(1)}%` : '—'}
            </p>
            <p className="font-mono text-xs text-on-surface-muted tabular-nums">
              {kpis ? `${kpis.errors_429_today} rate-limit (429)` : 'Loading...'}
            </p>
          </div>
        </article>

        {/* KPI 4: Saved So Far */}
        <article className="h-full bg-surface-card border border-border rounded-lg p-4 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-on-surface-muted">Saved So Far</h2>
            <PiggyBank className="w-4 h-4 text-emerald" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-mono text-[26px] leading-8 font-bold tracking-tight text-on-surface tabular-nums">
              {kpis ? formatUsd(kpis.saved_usd) : '—'}
            </p>
            <p className="font-mono text-xs text-on-surface-muted">all-time vs reference rate</p>
          </div>
        </article>
      </section>

      {/* Usage & Error Trend Chart */}
      <TrendChart data={data?.trend ?? []} range={range} onChangeRange={onChangeRange} />

      {/* Providers Quota Grid */}
      <section aria-label="Providers Quota" className="flex flex-col gap-4">
        <header className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[15px] font-semibold text-on-surface tracking-tight">
              Providers Quota
            </h2>
            <span className="font-mono text-xs text-on-surface-muted tabular-nums">
              {providers.length} configured · {kpis?.configured_providers ?? 0} keyed
            </span>
          </div>
          <span className="hidden sm:inline text-xs text-on-surface-muted">
            Ordered by auto-failover priority
          </span>
        </header>

        {loading && providers.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-[228px] rounded-lg bg-surface-card border border-border animate-pulse"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
            {providers.map((provider) => {
              const noKey = !provider.has_api_key;
              const isCooldown = provider.cooldown_remaining_sec > 0;
              const pctUsed = provider.quota_percent_used;
              const consoleUrl = getSafeConsoleUrl(provider);

              const barColor =
                pctUsed === null
                  ? 'bg-border-strong'
                  : pctUsed >= 90
                    ? 'bg-rose'
                    : pctUsed >= 70
                      ? 'bg-amber'
                      : 'bg-emerald';

              const pctTextColor =
                pctUsed === null
                  ? 'text-on-surface-muted'
                  : pctUsed >= 90
                    ? 'text-on-rose-subtle'
                    : pctUsed >= 70
                      ? 'text-on-amber-subtle'
                      : 'text-on-emerald-subtle';

              const borderStyle = noKey
                ? 'border-dashed border-border-strong'
                : isCooldown
                  ? 'border-amber/50'
                  : 'border-border';

              return (
                <article
                  key={provider.id}
                  className={`h-full bg-surface-card border ${borderStyle} rounded-lg p-4 flex flex-col justify-between gap-4`}
                >
                  <div className="flex flex-col gap-3">
                    <header className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <h3 className="text-sm font-semibold text-on-surface truncate">
                          {provider.name}
                        </h3>
                        <span className="font-mono text-[11px] text-on-surface-muted">
                          {provider.monitor_mode}
                        </span>
                      </div>
                      <StatusLabel
                        status={provider.status}
                        cooldownRemainingSec={provider.cooldown_remaining_sec}
                      />
                    </header>

                    <p className="font-mono text-xs text-on-surface-muted truncate">
                      {provider.default_model ?? `/proxy/${provider.slug}/v1`}
                    </p>

                    {/* Quota Progress */}
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                        <span className={noKey ? 'text-on-surface-muted' : 'text-on-surface'}>
                          {noKey
                            ? 'No quota data'
                            : provider.quota_remaining !== null
                              ? `${formatQuotaAmount(provider.quota_remaining, provider.quota_unit)} left`
                              : provider.quota_used !== null
                                ? `${formatQuotaAmount(provider.quota_used, provider.quota_unit)} used`
                                : 'Awaiting first request / poll'}
                        </span>
                        <span className={pctTextColor}>
                          {pctUsed !== null ? `${pctUsed.toFixed(1)}% used` : '—'}
                        </span>
                      </div>
                      <div
                        className="w-full h-1.5 rounded-full bg-surface-elevated overflow-hidden"
                        role="progressbar"
                        aria-valuenow={pctUsed ?? 0}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${provider.name} quota usage`}
                      >
                        <div
                          className={`h-full rounded-full transition-[width] duration-200 ${barColor}`}
                          style={{ width: `${pctUsed !== null ? Math.min(100, Math.max(0, pctUsed)) : 0}%` }}
                        />
                      </div>
                      <span className="font-mono text-[11px] text-on-surface-muted tabular-nums">
                        {noKey ? 'Add an API key to activate route' : provider.reset_label}
                      </span>
                    </div>

                    {/* 4-column mini metrics */}
                    <div className="grid grid-cols-4 gap-2 pt-3 border-t border-border">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[11px] font-medium text-on-surface-muted">TTFT</span>
                        <span className="font-mono text-xs font-semibold text-on-surface tabular-nums">
                          {formatLatencyMs(provider.avg_ttft_ms)}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[11px] font-medium text-on-surface-muted">Speed</span>
                        <span className="font-mono text-xs font-semibold text-on-surface tabular-nums">
                          {formatSpeed(provider.avg_tok_per_sec)}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[11px] font-medium text-on-surface-muted">429s</span>
                        <span
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            provider.errors_429_today > 0 ? 'text-on-rose-subtle' : 'text-on-surface'
                          }`}
                        >
                          {provider.requests_today > 0 ? provider.errors_429_today : '—'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[11px] font-medium text-on-surface-muted">Active</span>
                        <span className="font-mono text-xs font-semibold text-on-surface tabular-nums">
                          {provider.running_now}/{provider.max_concurrent}
                        </span>
                      </div>
                    </div>
                  </div>

                  <footer className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
                    <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                      {provider.has_api_key && provider.api_key_hint
                        ? `••••${provider.api_key_hint}`
                        : 'No key configured'}
                    </span>

                    {noKey ? (
                      <div className="flex items-center gap-1.5">
                        {consoleUrl && (
                          <a
                            href={consoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${provider.name} console`}
                            title="Open Console"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm bg-surface-elevated text-on-surface-muted border border-border hover:text-on-surface hover:border-border-strong transition-colors duration-100 whitespace-nowrap"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="text-xs font-medium">Open Console</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenEditModal(provider)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-sm bg-surface-elevated text-on-surface border border-border hover:border-border-strong transition-colors duration-100 whitespace-nowrap"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-emerald" aria-hidden="true" />
                          <span className="text-xs font-medium">Add Key</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        {consoleUrl && (
                          <a
                            href={consoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open ${provider.name} console`}
                            title="Open Console"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm bg-surface-elevated text-on-surface-muted border border-border hover:text-on-surface hover:border-border-strong transition-colors duration-100 whitespace-nowrap"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="text-xs font-medium">Open Console</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopy(provider.slug)}
                          aria-label={`Copy ${provider.name} proxy URL`}
                          title={`Copy ${getProxyBaseUrl(provider.slug)}`}
                          className="inline-flex items-center justify-center w-8 h-8 rounded-sm bg-surface-elevated text-on-surface-muted border border-border hover:text-on-surface hover:border-border-strong transition-colors duration-100"
                        >
                          {copiedSlug === provider.slug ? (
                            <Check className="w-3.5 h-3.5 text-emerald" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuickTest(provider)}
                          disabled={testingId === provider.id}
                          aria-label={`Test connection to ${provider.name}`}
                          title="Test Connection"
                          className="inline-flex items-center justify-center w-8 h-8 rounded-sm bg-surface-elevated text-on-surface-muted border border-border hover:text-on-emerald-subtle hover:border-border-strong disabled:opacity-60 transition-colors duration-100"
                        >
                          <Activity
                            className={`w-3.5 h-3.5 ${testingId === provider.id ? 'animate-pulse text-emerald' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    )}
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
