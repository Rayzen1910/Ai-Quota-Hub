import { describe, expect, it } from 'vitest';
import {
  clearCooldown,
  getCooldownRemainingSec,
  getRunningCount,
  parseRetryAfterSeconds,
  releaseSlot,
  setCooldown,
  tryAcquireSlot,
} from '../failover.ts';

describe('failover concurrency & cooldown tracker', () => {
  it('enforces max_concurrent slots cleanly and releases them', () => {
    const providerId = 9991;
    expect(getRunningCount(providerId)).toBe(0);
    expect(tryAcquireSlot(providerId, 2)).toBe(true);
    expect(tryAcquireSlot(providerId, 2)).toBe(true);
    expect(tryAcquireSlot(providerId, 2)).toBe(false);
    expect(getRunningCount(providerId)).toBe(2);

    releaseSlot(providerId);
    expect(getRunningCount(providerId)).toBe(1);
    expect(tryAcquireSlot(providerId, 2)).toBe(true);
    releaseSlot(providerId);
    releaseSlot(providerId);
    expect(getRunningCount(providerId)).toBe(0);
  });

  it('tracks and clears provider cooldown windows', () => {
    const providerId = 9992;
    clearCooldown(providerId);
    expect(getCooldownRemainingSec(providerId)).toBe(0);

    setCooldown(providerId, 30);
    const remaining = getCooldownRemainingSec(providerId);
    expect(remaining).toBeGreaterThan(25);
    expect(remaining).toBeLessThanOrEqual(30);

    clearCooldown(providerId);
    expect(getCooldownRemainingSec(providerId)).toBe(0);
  });

  it('parses Retry-After numeric seconds and falls back gracefully', () => {
    expect(parseRetryAfterSeconds('45', 60)).toBe(45);
    expect(parseRetryAfterSeconds('99999', 60)).toBe(3600);
    expect(parseRetryAfterSeconds('invalid', 60)).toBe(60);
    expect(parseRetryAfterSeconds(null, 30)).toBe(30);
  });
});
