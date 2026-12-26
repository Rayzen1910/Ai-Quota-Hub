import { listEnabledFailoverProvidersStmt, type ProviderRow } from './db.ts';

const runningCounts = new Map<number, number>();
const cooldownUntilMs = new Map<number, number>();

export function getRunningCount(providerId: number): number {
  return runningCounts.get(providerId) ?? 0;
}

export function tryAcquireSlot(providerId: number, maxConcurrent: number): boolean {
  const current = runningCounts.get(providerId) ?? 0;
  if (current >= maxConcurrent) {
    return false;
  }
  runningCounts.set(providerId, current + 1);
  return true;
}

export function releaseSlot(providerId: number): void {
  const current = runningCounts.get(providerId) ?? 0;
  if (current <= 1) {
    runningCounts.delete(providerId);
  } else {
    runningCounts.set(providerId, current - 1);
  }
}

export function setCooldown(providerId: number, seconds: number): void {
  const clamped = Math.max(5, Math.min(3600, Math.round(seconds)));
  cooldownUntilMs.set(providerId, Date.now() + clamped * 1000);
}

export function clearCooldown(providerId: number): void {
  cooldownUntilMs.delete(providerId);
}

export function getCooldownRemainingSec(providerId: number): number {
  const until = cooldownUntilMs.get(providerId);
  if (!until) return 0;
  const remaining = Math.ceil((until - Date.now()) / 1000);
  if (remaining <= 0) {
    cooldownUntilMs.delete(providerId);
    return 0;
  }
  return remaining;
}

export function parseRetryAfterSeconds(headerValue: string | null, fallbackSec: number): number {
  if (!headerValue) return fallbackSec;
  const trimmed = headerValue.trim();
  const numeric = Number(trimmed);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.min(3600, Math.ceil(numeric));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const deltaSec = Math.ceil((dateMs - Date.now()) / 1000);
    if (deltaSec > 0) return Math.min(3600, deltaSec);
  }
  return fallbackSec;
}

export function selectAutoFailoverCandidates(): ProviderRow[] {
  const rows = listEnabledFailoverProvidersStmt.all();
  return rows.filter((row) => {
    if (getCooldownRemainingSec(row.id) > 0) return false;
    if (getRunningCount(row.id) >= row.max_concurrent) return false;
    return true;
  });
}
