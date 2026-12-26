export function formatCompactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

export function formatQuotaAmount(
  value: number | null | undefined,
  unit: 'tokens' | 'requests' | 'usd' | 'unknown',
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (unit === 'usd') return `$${value.toFixed(2)}`;
  if (unit === 'requests') return `${formatCompactNumber(value)} req`;
  return formatCompactNumber(value);
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '$0.00';
  if (value > 0 && value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
}

export function formatLatencyMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

export function formatSpeed(tokPerSec: number | null | undefined): string {
  if (tokPerSec === null || tokPerSec === undefined || !Number.isFinite(tokPerSec)) return '—';
  return `${tokPerSec.toFixed(1)} t/s`;
}

export function formatLogTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function getProxyBaseUrl(slug: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  return `${origin}/proxy/${slug}/v1`;
}

export function formatCooldownText(seconds: number): string {
  if (seconds <= 0) return 'Online';
  if (seconds < 60) return `Cooldown ${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `Cooldown ${mins}m ${rem}s` : `Cooldown ${mins}m`;
}
