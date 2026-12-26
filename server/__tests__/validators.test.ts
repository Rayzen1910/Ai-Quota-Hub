import { describe, expect, it } from 'vitest';
import { isSafeUpstreamUrl, providerPayloadSchema, slugSchema } from '../validators.ts';

describe('validators', () => {
  it('accepts valid kebab-case slugs and rejects reserved "auto"', () => {
    expect(slugSchema.safeParse('100milionseek').success).toBe(true);
    expect(slugSchema.safeParse('google-ai-studio').success).toBe(true);
    expect(slugSchema.safeParse('auto').success).toBe(false);
    expect(slugSchema.safeParse('invalid slug!').success).toBe(false);
  });

  it('blocks loopback, metadata, and private IP addresses', () => {
    expect(isSafeUpstreamUrl('https://openrouter.ai/api/v1').ok).toBe(true);
    expect(isSafeUpstreamUrl('http://127.0.0.1:8080/v1').ok).toBe(false);
    expect(isSafeUpstreamUrl('http://localhost:3000/api').ok).toBe(false);
    expect(isSafeUpstreamUrl('http://169.254.169.254/latest/meta-data').ok).toBe(false);
    expect(isSafeUpstreamUrl('http://10.0.0.5/v1').ok).toBe(false);
    expect(isSafeUpstreamUrl('http://192.168.1.1/v1').ok).toBe(false);
    expect(isSafeUpstreamUrl('file:///etc/passwd').ok).toBe(false);
  });

  it('validates provider payloads and enforces timeout range (10-900)', () => {
    const valid = providerPayloadSchema.safeParse({
      name: 'My Provider',
      slug: 'my-provider',
      base_url: 'https://api.example.com/v1',
      monitor_mode: 'usage_local',
      max_concurrent: 5,
      timeout_sec: 600,
      priority: 10,
      ref_input_cost_per_m: 0.15,
      ref_output_cost_per_m: 0.6,
      is_enabled: true,
    });
    expect(valid.success).toBe(true);

    const badTimeout = providerPayloadSchema.safeParse({
      name: 'Bad Provider',
      slug: 'bad-provider',
      base_url: 'https://api.example.com/v1',
      monitor_mode: 'usage_local',
      timeout_sec: 5,
    });
    expect(badTimeout.success).toBe(false);

    const badJson = providerPayloadSchema.safeParse({
      name: 'Bad JSON',
      slug: 'bad-json',
      base_url: 'https://api.example.com/v1',
      monitor_mode: 'header_track',
      quota_config_json: '{oops',
    });
    expect(badJson.success).toBe(false);
  });
});
