import type { ProviderStatusKind } from '../types/quota';
import { formatCooldownText } from '../lib/format';

interface StatusLabelProps {
  status: ProviderStatusKind;
  cooldownRemainingSec?: number;
}

export function StatusLabel({ status, cooldownRemainingSec = 0 }: StatusLabelProps) {
  if (status === 'cooldown' || cooldownRemainingSec > 0) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-subtle text-on-amber-subtle shrink-0 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-amber" aria-hidden="true" />
        <span className="text-xs font-semibold tabular-nums">
          {formatCooldownText(cooldownRemainingSec)}
        </span>
      </span>
    );
  }

  if (status === 'rate_limited') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-rose-subtle text-on-rose-subtle shrink-0 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-rose" aria-hidden="true" />
        <span className="text-xs font-semibold">Rate Limited</span>
      </span>
    );
  }

  if (status === 'online') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-subtle text-on-emerald-subtle shrink-0 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald" aria-hidden="true" />
        <span className="text-xs font-semibold">Online</span>
      </span>
    );
  }

  if (status === 'disabled') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-surface-elevated border border-border text-on-surface-muted shrink-0 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-on-surface-muted" aria-hidden="true" />
        <span className="text-xs font-semibold">Disabled</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-surface-elevated border border-border text-on-surface-muted shrink-0 whitespace-nowrap">
      <span className="w-1.5 h-1.5 rounded-full bg-on-surface-muted" aria-hidden="true" />
      <span className="text-xs font-semibold">No Key</span>
    </span>
  );
}
