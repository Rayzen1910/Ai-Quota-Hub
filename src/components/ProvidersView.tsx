import { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { MonitorMode, ProviderPublic } from '../types/quota';
import { getProxyBaseUrl } from '../lib/format';
import { StatusLabel } from './StatusLabel';

type FilterMode = 'all' | MonitorMode | 'enabled';

interface InlineFeedback {
  ok: boolean;
  message: string;
}

interface ProvidersViewProps {
  providers: ProviderPublic[];
  loading: boolean;
  feedbackById: Record<number, InlineFeedback>;
  testingId: number | null;
  pollingId: number | null;
  pollingAll: boolean;
  togglingId: number | null;
  onAddProvider: () => void;
  onEditProvider: (provider: ProviderPublic) => void;
  onDeleteRequest: (provider: ProviderPublic) => void;
  onToggleProvider: (provider: ProviderPublic, nextEnabled: boolean) => void;
  onTestProvider: (provider: ProviderPublic) => void;
  onPollProvider: (provider: ProviderPublic) => void;
  onPollAll: () => void;
}

export function ProvidersView({
  providers,
  loading,
  feedbackById,
  testingId,
  pollingId,
  pollingAll,
  togglingId,
  onAddProvider,
  onEditProvider,
  onDeleteRequest,
  onToggleProvider,
  onTestProvider,
  onPollProvider,
  onPollAll,
}: ProvidersViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredProviders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return providers.filter((p) => {
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.default_model ?? '').toLowerCase().includes(q);
      if (!matchesQuery) return false;
      if (filterMode === 'enabled') return p.is_enabled;
      if (filterMode !== 'all') return p.monitor_mode === filterMode;
      return true;
    });
  }, [providers, searchQuery, filterMode]);

  const handleCopyText = (key: string, value: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(value).catch(() => {});
    }
    setCopiedId(key);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === key ? null : prev));
    }, 1400);
  };

  const [showFullConfig, setShowFullConfig] = useState(false);

  const apiPollCount = providers.filter(
    (p) => p.monitor_mode === 'api_poll' && p.is_enabled && p.has_api_key,
  ).length;

  const autoBaseUrl = getProxyBaseUrl('auto');
  const autoSnippet = `"baseURL": "${autoBaseUrl}"`;
  const fullOpenCodeConfig = JSON.stringify(
    {
      provider: {
        'ai-quota-hub': {
          npm: '@ai-sdk/openai-compatible',
          name: 'AI Quota Hub (Auto-Failover)',
          options: {
            baseURL: autoBaseUrl,
            apiKey: 'local-proxy',
          },
          models: {
            'deepseek-v4.1-flash-free': { name: 'DeepSeek v4.1 Flash Free' },
          },
        },
      },
    },
    null,
    2,
  );

  const filterButtons: Array<{ id: FilterMode; label: string; mono?: boolean }> = [
    { id: 'all', label: `All (${providers.length})` },
    { id: 'api_poll', label: 'api_poll', mono: true },
    { id: 'header_track', label: 'header_track', mono: true },
    { id: 'usage_local', label: 'usage_local', mono: true },
    { id: 'enabled', label: 'Enabled' },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Top Header */}
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] leading-7 font-semibold tracking-tight text-on-surface">
            Providers
          </h1>
          <p className="text-[13px] text-on-surface-muted">
            Configure OpenAI-compatible endpoints, monitoring modes, and auto-failover priority
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onPollAll}
            disabled={pollingAll || apiPollCount === 0}
            title={
              apiPollCount === 0
                ? 'Enable and add keys to api_poll providers first'
                : `Poll ${apiPollCount} api_poll provider(s)`
            }
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md bg-surface-elevated text-on-surface border border-border hover:border-border-strong disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-100 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-on-surface-muted ${pollingAll ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="text-xs font-medium">
              {pollingAll ? 'Polling...' : 'Poll All (api_poll)'}
            </span>
          </button>

          <button
            type="button"
            onClick={onAddProvider}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-primary text-on-primary hover:bg-emerald/90 transition-colors duration-100 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="text-xs font-semibold">Add Provider</span>
          </button>
        </div>
      </header>

      {/* Filter & Search Bar */}
      <section aria-label="Filter Providers" className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-col md:flex-row md:items-center gap-3 flex-1 min-w-0">
          <div className="relative w-full md:w-64 shrink-0">
            <Search
              className="w-4 h-4 text-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name or slug..."
              aria-label="Search provider name or slug"
              className="w-full pl-9 pr-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface placeholder:text-on-surface-muted text-xs focus:outline-none focus:border-border-strong"
            />
          </div>

          <div
            role="group"
            aria-label="Filter by mode or status"
            className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-surface-card border border-border"
          >
            {filterButtons.map((btn) => {
              const active = filterMode === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilterMode(btn.id)}
                  className={`px-3 py-1 rounded-sm text-xs transition-colors duration-100 whitespace-nowrap ${
                    btn.mono ? 'font-mono' : 'font-medium tabular-nums'
                  } ${
                    active
                      ? 'bg-surface-elevated text-on-surface border border-border'
                      : 'text-on-surface-muted hover:text-on-surface border border-transparent'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>

        <span className="font-mono text-xs text-on-surface-muted whitespace-nowrap">
          Auto-failover order: priority ASC
        </span>
      </section>

      {/* Management Table */}
      <section aria-label="Providers Configuration Table" className="bg-surface-card border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[960px]">
            <thead>
              <tr className="bg-surface-elevated border-b border-border text-[11px] font-semibold text-on-surface-muted">
                <th scope="col" className="px-4 py-3">
                  Priority &amp; Provider
                </th>
                <th scope="col" className="px-4 py-3">
                  Mode &amp; Model
                </th>
                <th scope="col" className="px-4 py-3">
                  API Key
                </th>
                <th scope="col" className="px-4 py-3">
                  Limits &amp; Timeout
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading && providers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-on-surface-muted">
                    Loading providers...
                  </td>
                </tr>
              ) : filteredProviders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-xs text-on-surface-muted">
                    No providers match your current search or filter.
                  </td>
                </tr>
              ) : (
                filteredProviders.map((provider) => {
                  const fb = feedbackById[provider.id];
                  const isApiPoll = provider.monitor_mode === 'api_poll';
                  const copyKey = `row-${provider.id}`;
                  const proxyUrl = getProxyBaseUrl(provider.slug);

                  return (
                    <tr
                      key={provider.id}
                      className={`transition-colors duration-100 ${
                        provider.is_enabled
                          ? 'hover:bg-surface-elevated/40'
                          : 'bg-surface/60 hover:bg-surface-elevated/30'
                      }`}
                    >
                      {/* Priority & Provider */}
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-start gap-3">
                          <span className="font-mono text-xs px-2 py-0.5 rounded-xs bg-surface-elevated border border-border text-on-surface tabular-nums shrink-0">
                            #{provider.priority}
                          </span>
                          <div className="flex flex-col gap-0.5 min-w-0">
                            <span
                              className={`text-sm font-semibold ${
                                provider.is_enabled ? 'text-on-surface' : 'text-on-surface-muted'
                              }`}
                            >
                              {provider.name}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <code className="font-mono text-xs text-on-surface-muted">
                                /proxy/{provider.slug}/v1
                              </code>
                              <button
                                type="button"
                                onClick={() => handleCopyText(copyKey, proxyUrl)}
                                aria-label={`Copy ${proxyUrl}`}
                                className="inline-flex items-center justify-center text-on-surface-muted hover:text-on-surface"
                              >
                                {copiedId === copyKey ? (
                                  <Check className="w-3.5 h-3.5 text-emerald" aria-hidden="true" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Mode & Model */}
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`font-mono text-xs px-1.5 py-0.5 rounded-xs border border-border ${
                              isApiPoll
                                ? 'bg-sky-subtle text-on-sky-subtle'
                                : 'bg-surface-elevated text-on-surface'
                            }`}
                          >
                            {provider.monitor_mode}
                          </span>
                          <span className="font-mono text-xs text-on-surface-muted">
                            {provider.default_model ?? '—'}
                          </span>
                        </div>
                      </td>

                      {/* API Key */}
                      <td className="px-4 py-3.5 align-top">
                        {provider.has_api_key && provider.api_key_hint ? (
                          <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                            ••••{provider.api_key_hint}
                          </span>
                        ) : (
                          <span className="text-xs font-medium text-on-amber-subtle">
                            Not configured
                          </span>
                        )}
                      </td>

                      {/* Limits & Timeout */}
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex flex-col gap-0.5 font-mono text-xs tabular-nums">
                          <span className="text-on-surface">
                            {provider.manual_limit_rpm
                              ? `${provider.manual_limit_rpm} RPM · ${provider.max_concurrent} conc.`
                              : `${provider.max_concurrent} concurrent`}
                          </span>
                          <span className="text-on-surface-muted">
                            {provider.timeout_sec}s timeout
                          </span>
                        </div>
                      </td>

                      {/* Status & Enable Toggle */}
                      <td className="px-4 py-3.5 align-top">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={provider.is_enabled}
                            aria-label={`Toggle ${provider.name} enabled`}
                            disabled={togglingId === provider.id}
                            onClick={() => onToggleProvider(provider, !provider.is_enabled)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-100 disabled:opacity-60 ${
                              provider.is_enabled
                                ? 'bg-emerald'
                                : 'bg-surface-elevated border border-border'
                            }`}
                          >
                            <span
                              className={`inline-block rounded-full transition-transform duration-100 ${
                                provider.is_enabled
                                  ? 'h-4 w-4 translate-x-4 bg-on-primary'
                                  : 'h-3.5 w-3.5 translate-x-0 bg-on-surface-muted'
                              }`}
                            />
                          </button>
                          <StatusLabel
                            status={provider.status}
                            cooldownRemainingSec={provider.cooldown_remaining_sec}
                          />
                        </div>
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3.5 align-top text-right">
                        <div className="flex flex-col items-end gap-1.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onTestProvider(provider)}
                              disabled={testingId === provider.id}
                              className="px-2.5 py-1 rounded-sm bg-surface-elevated border border-border text-xs font-medium text-on-surface hover:border-border-strong disabled:opacity-60 transition-colors whitespace-nowrap"
                            >
                              {testingId === provider.id ? 'Testing...' : 'Test'}
                            </button>

                            <button
                              type="button"
                              onClick={() => onPollProvider(provider)}
                              disabled={!isApiPoll || pollingId === provider.id}
                              title={
                                isApiPoll
                                  ? 'Poll quota endpoint now'
                                  : 'Polling only available for api_poll mode'
                              }
                              className="px-2.5 py-1 rounded-sm bg-surface-elevated border border-border text-xs font-medium text-on-surface hover:border-border-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                            >
                              {pollingId === provider.id ? 'Polling...' : 'Poll'}
                            </button>

                            <button
                              type="button"
                              onClick={() => onEditProvider(provider)}
                              className="px-2.5 py-1 rounded-sm bg-surface-elevated border border-border text-xs font-medium text-on-surface-muted hover:text-on-surface hover:border-border-strong transition-colors whitespace-nowrap"
                            >
                              Edit
                            </button>

                            <button
                              type="button"
                              onClick={() => onDeleteRequest(provider)}
                              aria-label={`Delete ${provider.name}`}
                              className="inline-flex items-center justify-center w-7 h-7 rounded-sm bg-surface-elevated border border-border text-on-surface-muted hover:text-on-rose-subtle hover:border-rose/50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          {fb && (
                            <span
                              className={`font-mono text-[11px] tabular-nums ${
                                fb.ok ? 'text-on-emerald-subtle' : 'text-on-amber-subtle'
                              }`}
                            >
                              {fb.message}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* OpenCode Config Snippet Helper Strip */}
      <section
        aria-label="OpenCode Configuration Hint"
        className="bg-surface-card border border-border rounded-lg p-4 flex flex-col gap-3"
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Code2 className="w-4 h-4 text-emerald shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-on-surface">OpenCode Gateway Config</h2>
              <span className="font-mono text-xs text-on-surface-muted">opencode.json</span>
            </div>
            <p className="text-xs text-on-surface-muted">
              Point your local OpenCode provider baseURL to the unified auto-failover endpoint for
              automatic priority routing.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-md bg-surface-elevated border border-border overflow-x-auto">
              <code className="font-mono text-xs text-on-surface whitespace-nowrap">{autoSnippet}</code>
              <button
                type="button"
                onClick={() => handleCopyText('opencode-snippet', autoSnippet)}
                aria-label="Copy OpenCode baseURL config snippet"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-surface-card border border-border text-on-surface-muted hover:text-on-surface hover:border-border-strong transition-colors shrink-0 whitespace-nowrap"
              >
                {copiedId === 'opencode-snippet' ? (
                  <Check className="w-3.5 h-3.5 text-emerald" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span className="text-[11px] font-medium">
                  {copiedId === 'opencode-snippet' ? 'Copied' : 'Copy'}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowFullConfig((prev) => !prev)}
              className="px-3 py-2 rounded-md bg-surface-elevated border border-border text-xs font-medium text-on-surface hover:border-border-strong transition-colors whitespace-nowrap"
            >
              {showFullConfig ? 'Hide JSON' : 'Full JSON'}
            </button>
          </div>
        </div>

        {showFullConfig && (
          <div className="relative rounded-md bg-surface border border-border p-3 overflow-x-auto">
            <button
              type="button"
              onClick={() => handleCopyText('opencode-full', fullOpenCodeConfig)}
              aria-label="Copy full opencode.json example"
              className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface hover:border-border-strong transition-colors"
            >
              {copiedId === 'opencode-full' ? (
                <Check className="w-3.5 h-3.5 text-emerald" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="text-[11px] font-medium">
                {copiedId === 'opencode-full' ? 'Copied' : 'Copy JSON'}
              </span>
            </button>
            <pre className="font-mono text-xs text-on-surface leading-relaxed pr-20">
              {fullOpenCodeConfig}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
