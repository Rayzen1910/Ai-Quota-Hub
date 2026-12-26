import { describe, expect, it } from 'vitest';
import {
  decodeSnapshotValues,
  getByJsonPath,
  parseQuotaConfig,
} from '../quota-parsers.ts';

describe('quota-parsers', () => {
  it('extracts nested values via safe JSON dot paths', () => {
    const openRouterPayload = {
      data: {
        limit: 25,
        usage: 10.2,
        limit_remaining: 14.8,
      },
    };

    expect(getByJsonPath(openRouterPayload, 'data.limit')).toBe(25);
    expect(getByJsonPath(openRouterPayload, 'data.usage')).toBe(10.2);
    expect(getByJsonPath(openRouterPayload, 'data.limit_remaining')).toBe(14.8);
    expect(getByJsonPath(openRouterPayload, 'data.missing.field')).toBeUndefined();
  });

  it('blocks prototype pollution keys during JSON path traversal', () => {
    const obj = { safe: { value: 1 } };
    expect(getByJsonPath(obj, '__proto__.polluted')).toBeUndefined();
    expect(getByJsonPath(obj, 'constructor.prototype')).toBeUndefined();
    expect(getByJsonPath(obj, 'prototype')).toBeUndefined();
  });

  it('parses header_track and api_poll config JSON safely', () => {
    const cfg = parseQuotaConfig(
      JSON.stringify({
        remaining_tokens_header: 'x-quota-remaining',
        limit_tokens_header: 'x-quota-limit',
        unit: 'tokens',
      }),
    );
    expect(cfg.remaining_tokens_header).toBe('x-quota-remaining');
    expect(cfg.limit_tokens_header).toBe('x-quota-limit');
    expect(cfg.unit).toBe('tokens');

    expect(parseQuotaConfig('invalid json')).toEqual({});
    expect(parseQuotaConfig('[1,2,3]')).toEqual({});
    expect(parseQuotaConfig(null)).toEqual({});
  });

  it('decodes USD micro-scaled snapshot values accurately', () => {
    const decoded = decodeSnapshotValues(
      {
        id: 1,
        provider_id: 3,
        source: 'api_poll',
        quota_limit: 250000,
        quota_used: 102000,
        quota_remaining: 148000,
        reset_at: null,
        raw_json: JSON.stringify({ unit: 'usd', scale: 10000 }),
        recorded_at: new Date().toISOString(),
      },
      'usd',
    );

    expect(decoded.limit).toBe(25);
    expect(decoded.used).toBe(10.2);
    expect(decoded.remaining).toBe(14.8);
  });
});
