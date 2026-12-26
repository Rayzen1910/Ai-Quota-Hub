import { ChevronLeft, ChevronRight, RefreshCw, Terminal } from 'lucide-react';
import type { LogsResponse, ProviderPublic } from '../types/quota';
import { formatLatencyMs, formatLogTime, formatSpeed } from '../lib/format';

interface LogsViewProps {
  logs: LogsResponse | null;
  providers: ProviderPublic[];
  loading: boolean;
  providerIdFilter: string;
  statusFilter: string;
  onChangeProviderFilter: (providerId: string) => void;
  onChangeStatusFilter: (status: string) => void;
  onChangePage: (page: number) => void;
  onRefresh: () => void;
}

export function LogsView({
  logs,
  providers,
  loading,
  providerIdFilter,
  statusFilter,
  onChangeProviderFilter,
  onChangeStatusFilter,
  onChangePage,
  onRefresh,
}: LogsViewProps) {
  const items = logs?.items ?? [];
  const page = logs?.page ?? 1;
  const totalPages = logs?.total_pages ?? 1;
  const total = logs?.total ?? 0;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] leading-7 font-semibold tracking-tight text-on-surface">
            Request Logs
          </h1>
          <p className="text-[13px] text-on-surface-muted">
            Paginated history of proxied requests, token counts, latency, and rate-limit errors
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 self-start sm:self-auto px-3.5 py-2 rounded-md bg-surface-elevated text-on-surface border border-border hover:border-border-strong disabled:opacity-60 transition-colors whitespace-nowrap"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 text-on-surface-muted ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span className="text-xs font-medium">Refresh</span>
        </button>
      </header>

      {/* Filters */}
      <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={providerIdFilter}
            onChange={(e) => onChangeProviderFilter(e.target.value)}
            aria-label="Filter logs by provider"
            className="px-3 py-2 rounded-md bg-surface-elevated border border-border text-xs text-on-surface focus:outline-none focus:border-border-strong"
          >
            <option value="">All Providers</option>
            {providers.map((p) => (
              <option key={p.id} value={String(p.id)}>
                {p.name} ({p.slug})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => onChangeStatusFilter(e.target.value)}
            aria-label="Filter logs by HTTP status"
            className="px-3 py-2 rounded-md bg-surface-elevated border border-border text-xs text-on-surface focus:outline-none focus:border-border-strong"
          >
            <option value="">All Status Codes</option>
            <option value="2xx">2xx OK</option>
            <option value="429">429 Rate Limit</option>
            <option value="non2xx">All Non-2xx</option>
            <option value="5xx">5xx Upstream Error</option>
          </select>
        </div>

        <span className="font-mono text-xs text-on-surface-muted tabular-nums">
          {total.toLocaleString()} {total === 1 ? 'record' : 'records'}
        </span>
      </section>

      {/* Logs Table */}
      <section className="bg-surface-card border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[980px]">
            <thead>
              <tr className="bg-surface-elevated border-b border-border text-[11px] font-semibold text-on-surface-muted">
                <th scope="col" className="px-4 py-3">
                  Time
                </th>
                <th scope="col" className="px-4 py-3">
                  Provider
                </th>
                <th scope="col" className="px-4 py-3">
                  Model
                </th>
                <th scope="col" className="px-4 py-3">
                  Status
                </th>
                <th scope="col" className="px-4 py-3">
                  Stream
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  In / Out Tokens
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  TTFT
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Speed
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Duration
                </th>
                <th scope="col" className="px-4 py-3">
                  Error Code
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border font-mono text-xs">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center font-sans text-xs text-on-surface-muted">
                    Loading request logs...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center font-sans">
                    <div className="flex flex-col items-center gap-2">
                      <Terminal className="w-6 h-6 text-on-surface-muted" aria-hidden="true" />
                      <p className="text-sm font-medium text-on-surface">No request logs yet</p>
                      <p className="text-xs text-on-surface-muted max-w-md">
                        Proxy requests sent to <code className="font-mono text-on-surface">/proxy/:slug/v1/*</code>{' '}
                        or <code className="font-mono text-on-surface">/proxy/auto/v1/*</code> will
                        appear here in real time.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((log) => {
                  const statusTone =
                    log.status_code >= 200 && log.status_code < 300
                      ? 'text-on-emerald-subtle'
                      : log.status_code === 429
                        ? 'text-on-amber-subtle'
                        : 'text-on-rose-subtle';

                  return (
                    <tr
                      key={log.id}
                      className="hover:bg-surface-elevated/40 transition-colors duration-100"
                    >
                      <td className="px-4 py-2.5 text-on-surface-muted tabular-nums whitespace-nowrap">
                        {formatLogTime(log.created_at)}
                      </td>
                      <td className="px-4 py-2.5 font-sans text-on-surface whitespace-nowrap">
                        {log.provider_name}
                      </td>
                      <td className="px-4 py-2.5 text-on-surface-muted max-w-[200px] truncate">
                        {log.model ?? '—'}
                      </td>
                      <td className={`px-4 py-2.5 font-semibold tabular-nums whitespace-nowrap ${statusTone}`}>
                        {log.status_code}
                      </td>
                      <td className="px-4 py-2.5 text-on-surface-muted whitespace-nowrap">
                        {log.is_stream ? 'SSE' : 'JSON'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-on-surface tabular-nums whitespace-nowrap">
                        {log.prompt_tokens.toLocaleString()} / {log.completion_tokens.toLocaleString()}
                      </td>
                      <td className="px-4 py-2.5 text-right text-on-surface-muted tabular-nums whitespace-nowrap">
                        {formatLatencyMs(log.ttft_ms)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-on-surface-muted tabular-nums whitespace-nowrap">
                        {formatSpeed(log.tok_per_sec)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-on-surface-muted tabular-nums whitespace-nowrap">
                        {formatLatencyMs(log.duration_ms)}
                      </td>
                      <td className="px-4 py-2.5 text-on-rose-subtle whitespace-nowrap">
                        {log.error_code ?? <span className="text-on-surface-muted">—</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <footer className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border bg-surface-card">
          <span className="font-mono text-xs text-on-surface-muted tabular-nums">
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => onChangePage(page - 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm bg-surface-elevated border border-border text-xs text-on-surface hover:border-border-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => onChangePage(page + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm bg-surface-elevated border border-border text-xs text-on-surface hover:border-border-strong disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
