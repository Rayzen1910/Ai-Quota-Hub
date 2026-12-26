import net from 'node:net';
import { z } from 'zod';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.internal',
]);

function isPrivateOrLoopbackIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateOrLoopbackIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::' || normalized === '0:0:0:0:0:0:0:1') {
    return true;
  }
  if (normalized.startsWith('fc') || normalized.startsWith('fd') || normalized.startsWith('fe80:')) {
    return true;
  }
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice('::ffff:'.length);
    return isPrivateOrLoopbackIPv4(v4);
  }
  return false;
}

export function isSafeUpstreamUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Must be a valid URL starting with https:// or http://' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'Only http:// and https:// URLs are allowed' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, reason: 'URL must include a hostname' };
  }

  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.localhost') || host.endsWith('.local')) {
    return { ok: false, reason: 'Loopback and local hostnames are blocked for security' };
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4 && isPrivateOrLoopbackIPv4(host)) {
    return { ok: false, reason: 'Private and loopback IP addresses are blocked for security' };
  }
  if (ipVersion === 6 && isPrivateOrLoopbackIPv6(host)) {
    return { ok: false, reason: 'Private and loopback IPv6 addresses are blocked for security' };
  }

  return { ok: true, url: parsed };
}

const safeUrlSchema = z
  .string()
  .trim()
  .min(1, 'URL is required')
  .superRefine((val, ctx) => {
    const check = isSafeUpstreamUrl(val);
    if (!check.ok) {
      ctx.addIssue({ code: 'custom', message: check.reason });
    }
  });

const optionalSafeUrlSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    const trimmed = typeof val === 'string' ? val.trim() : '';
    return trimmed.length > 0 ? trimmed : null;
  })
  .superRefine((val, ctx) => {
    if (val !== null) {
      const check = isSafeUpstreamUrl(val);
      if (!check.ok) {
        ctx.addIssue({ code: 'custom', message: check.reason });
      }
    }
  });

const optionalIntSchema = (min: number, max: number) =>
  z
    .union([z.number(), z.string(), z.null(), z.undefined()])
    .transform((val) => {
      if (val === null || val === undefined || val === '') return null;
      const num = typeof val === 'number' ? val : Number(val);
      return Number.isFinite(num) ? Math.round(num) : Number.NaN;
    })
    .superRefine((val, ctx) => {
      if (val === null) return;
      if (!Number.isFinite(val) || val < min || val > max) {
        ctx.addIssue({ code: 'custom', message: `Must be between ${min} and ${max}` });
      }
    });

const optionalJsonStringSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((val) => {
    const trimmed = typeof val === 'string' ? val.trim() : '';
    return trimmed.length > 0 ? trimmed : null;
  })
  .superRefine((val, ctx) => {
    if (val === null) return;
    try {
      const parsed: unknown = JSON.parse(val);
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        ctx.addIssue({ code: 'custom', message: 'Quota config must be a JSON object' });
      }
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Must be valid JSON' });
    }
  });

export const monitorModeSchema = z.enum(['api_poll', 'header_track', 'usage_local']);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Slug must be at least 2 characters')
  .max(64, 'Slug must be at most 64 characters')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers, and hyphens only')
  .refine((val) => val !== 'auto', 'Slug "auto" is reserved for the auto-failover router');

export const providerPayloadSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80, 'Name is too long'),
  slug: slugSchema,
  base_url: safeUrlSchema,
  api_key: z
    .union([z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => (typeof val === 'string' ? val.trim() : '')),
  default_model: z
    .union([z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => {
      const trimmed = typeof val === 'string' ? val.trim() : '';
      return trimmed.length > 0 ? trimmed : null;
    }),
  monitor_mode: monitorModeSchema,
  quota_config_json: optionalJsonStringSchema.optional(),
  status_url: optionalSafeUrlSchema.optional(),
  manual_limit_tokens: optionalIntSchema(0, 100_000_000_000).optional(),
  manual_limit_rpd: optionalIntSchema(0, 10_000_000).optional(),
  manual_limit_rpm: optionalIntSchema(0, 1_000_000).optional(),
  max_concurrent: z.coerce.number().int().min(1, 'Min 1').max(200, 'Max 200').default(5),
  timeout_sec: z.coerce.number().int().min(10, 'Min 10s').max(900, 'Max 900s').default(120),
  priority: z.coerce.number().int().min(1, 'Min 1').max(9999, 'Max 9999').default(100),
  ref_input_cost_per_m: z.coerce.number().min(0).max(1000).default(0.15),
  ref_output_cost_per_m: z.coerce.number().min(0).max(1000).default(0.6),
  is_enabled: z.boolean().default(true),
});

export const providerPatchSchema = providerPayloadSchema.partial();

export const testDraftSchema = z.object({
  provider_id: z.coerce.number().int().positive().optional(),
  base_url: safeUrlSchema,
  api_key: z
    .union([z.string(), z.null(), z.undefined()])
    .optional()
    .transform((val) => (typeof val === 'string' ? val.trim() : '')),
  timeout_sec: z.coerce.number().int().min(5).max(60).default(15),
});

export const toggleSchema = z.object({
  is_enabled: z.boolean(),
});

export function formatZodError(error: z.ZodError): { message: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || 'form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  const firstMessage = error.issues[0]?.message ?? 'Invalid input payload';
  return { message: firstMessage, fieldErrors };
}
