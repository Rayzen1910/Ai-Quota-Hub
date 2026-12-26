import {
  Bar,
  CartesianGrid,
  ComposedChart,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3 } from 'lucide-react';
import type { TrendBucket } from '../types/quota';
import { formatCompactNumber } from '../lib/format';

interface TrendChartProps {
  data: TrendBucket[];
  range: '24h' | '7d';
  onChangeRange: (range: '24h' | '7d') => void;
}

interface ChartDatum extends TrendBucket {
  errorMarkerY: number | null;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: ChartDatum }>;
}

function ChartTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="px-3 py-2 rounded-sm bg-surface-elevated border border-border-strong shadow-lg flex flex-col gap-0.5">
      <span className="font-mono text-[11px] text-on-surface-muted tabular-nums">{item.label}</span>
      <span className="font-mono text-xs font-semibold text-sky tabular-nums">
        {formatCompactNumber(item.tokens)} tokens
      </span>
      <span className="font-mono text-[11px] text-on-surface-muted tabular-nums">
        {item.requests} req ·{' '}
        <span className={item.errors_429 > 0 ? 'text-on-rose-subtle' : ''}>
          {item.errors_429} × 429
        </span>
      </span>
    </div>
  );
}

export function TrendChart({ data, range, onChangeRange }: TrendChartProps) {
  const hasAnyData = data.some((d) => d.tokens > 0 || d.requests > 0 || d.errors_429 > 0);
  const maxTokens = Math.max(...data.map((d) => d.tokens), 100);

  const chartData: ChartDatum[] = data.map((d) => ({
    ...d,
    errorMarkerY: d.errors_429 > 0 ? Math.max(d.tokens + maxTokens * 0.08, maxTokens * 0.12) : null,
  }));

  return (
    <section
      aria-label="Token Usage and 429 Errors Trend"
      className="bg-surface-card border border-border rounded-lg p-4 lg:p-5 flex flex-col gap-4"
    >
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <h2 className="text-[15px] font-semibold text-on-surface tracking-tight">
            Token Usage &amp; 429 Errors
          </h2>
          <div className="flex items-center gap-4 text-xs text-on-surface-muted">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-xs bg-sky" aria-hidden="true" />
              <span>Token Volume</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-rose" aria-hidden="true" />
              <span>429 Spike</span>
            </span>
          </div>
        </div>

        <div
          role="group"
          aria-label="Timeframe"
          className="inline-flex items-center self-start sm:self-auto p-0.5 rounded-md bg-surface-elevated border border-border"
        >
          {(['24h', '7d'] as const).map((option) => {
            const active = range === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeRange(option)}
                className={`px-3 py-1 rounded-sm font-mono text-xs transition-colors duration-100 whitespace-nowrap ${
                  active
                    ? 'bg-surface-card text-on-surface border border-border'
                    : 'text-on-surface-muted hover:text-on-surface border border-transparent'
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      </header>

      {!hasAnyData ? (
        <div className="h-[210px] rounded-md border border-dashed border-border flex flex-col items-center justify-center gap-2 px-4 text-center">
          <BarChart3 className="w-6 h-6 text-on-surface-muted" aria-hidden="true" />
          <p className="text-sm font-medium text-on-surface">No proxy traffic recorded yet</p>
          <p className="text-xs text-on-surface-muted max-w-md">
            Send a request through <code className="font-mono text-on-surface">/proxy/auto/v1</code>{' '}
            or a provider route to populate hourly token usage and rate-limit spikes.
          </p>
        </div>
      ) : (
        <div className="w-full h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 14, right: 10, left: -8, bottom: 0 }}>
              <CartesianGrid stroke="#27272a" strokeDasharray="4 4" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#a1a1aa', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                axisLine={{ stroke: '#27272a' }}
                tickLine={false}
                interval={range === '24h' ? 2 : 0}
              />
              <YAxis
                tickFormatter={(val: number) => formatCompactNumber(val)}
                tick={{ fill: '#a1a1aa', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
              <Bar
                dataKey="tokens"
                fill="#38bdf8"
                fillOpacity={0.85}
                radius={[3, 3, 0, 0]}
                maxBarSize={36}
              />
              <Scatter
                dataKey="errorMarkerY"
                fill="#f43f5e"
                stroke="#111113"
                strokeWidth={2}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
