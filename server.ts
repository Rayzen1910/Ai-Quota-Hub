import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { NODE_ENV, PORT, ENCRYPTION_KEY_CONFIGURED } from './server/env.ts';
import {
  db,
  deleteProviderStmt,
  getLatestSnapshotByProviderStmt,
  getProviderByIdStmt,
  getProviderBySlugStmt,
  insertProviderStmt,
  listProvidersStmt,
  toProviderPublic,
  toQuotaSnapshotPublic,
  toRequestLogEntry,
  toggleProviderStmt,
  updateProviderStmt,
  type ProviderRow,
  type RequestLogRow,
} from './server/db.ts';
import { decryptApiKey, encryptApiKey, getKeyHint } from './server/crypto.ts';
import { getCooldownRemainingSec, getRunningCount, clearCooldown } from './server/failover.ts';
import { captureHeaderQuotaSnapshot, pollProviderQuota } from './server/quota-parsers.ts';
import { handleAutoFailoverProxy, handleSingleProviderProxy } from './server/proxy-core.ts';
import { buildOverview } from './server/analytics.ts';
import {
  formatZodError,
  isSafeUpstreamUrl,
  providerPatchSchema,
  providerPayloadSchema,
  testDraftSchema,
  toggleSchema,
} from './server/validators.ts';
import type { LogsResponse, QuotaSnapshotPublic, TestConnectionResult } from './src/types/quota.ts';

type TestConnectionWithQuotaResult = TestConnectionResult & {
  quota_captured?: boolean;
  quota_snapshot?: QuotaSnapshotPublic | null;
};

async function testUpstreamModels(
  baseUrl: string,
  apiKey: string,
  timeoutSec: number,
  provider?: ProviderRow,
): Promise<TestConnectionWithQuotaResult> {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const modelsUrl = `${normalizedBase}/models`;
  const urlCheck = isSafeUpstreamUrl(modelsUrl);
  if (!urlCheck.ok) {
    return {
      ok: false,
      status: null,
      status_code: null,
      latency_ms: 0,
      model_count: null,
      message: urlCheck.reason,
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const handle = setTimeout(() => controller.abort(), Math.min(30, Math.max(5, timeoutSec)) * 1000);

  try {
    const response = await fetch(urlCheck.url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - startedAt);

    let quotaCaptured = false;
    let quotaSnapshot: QuotaSnapshotPublic | null = null;
    if (provider && provider.monitor_mode === 'header_track') {
      quotaCaptured = captureHeaderQuotaSnapshot(provider, response.headers);
      if (quotaCaptured) {
        const latest = getLatestSnapshotByProviderStmt.get(provider.id);
        quotaSnapshot = latest ? toQuotaSnapshotPublic(latest) : null;
      }
    }

    const quotaMeta =
      provider && provider.monitor_mode === 'header_track'
        ? { quota_captured: quotaCaptured, quota_snapshot: quotaSnapshot }
        : {};

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        status_code: response.status,
        latency_ms: latencyMs,
        model_count: null,
        message: quotaCaptured
          ? `${response.status} ${response.statusText || 'Error'} · quota updated`
          : `${response.status} ${response.statusText || 'Error'}`,
        ...quotaMeta,
      };
    }

    let modelCount: number | null = null;
    try {
      const payload: unknown = await response.json();
      if (payload && typeof payload === 'object') {
        const data = (payload as Record<string, unknown>)['data'];
        if (Array.isArray(data)) {
          modelCount = data.length;
        } else {
          const models = (payload as Record<string, unknown>)['models'];
          if (Array.isArray(models)) modelCount = models.length;
        }
      }
    } catch {
      modelCount = null;
    }

    const baseMessage =
      modelCount !== null
        ? `${response.status} OK · ${latencyMs}ms · ${modelCount} models`
        : `${response.status} OK · ${latencyMs}ms`;

    return {
      ok: true,
      status: response.status,
      status_code: response.status,
      latency_ms: latencyMs,
      model_count: modelCount,
      message: quotaCaptured ? `${baseMessage} · quota updated` : baseMessage,
      ...quotaMeta,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'Connection timed out'
        : err instanceof Error
          ? err.message
          : 'Network error';
    return {
      ok: false,
      status: null,
      status_code: null,
      latency_ms: latencyMs,
      model_count: null,
      message,
    };
  } finally {
    clearTimeout(handle);
  }
}

function parseProviderId(rawId: string): number | null {
  const num = Number.parseInt(rawId, 10);
  if (!Number.isFinite(num) || num <= 0 || String(num) !== rawId) return null;
  return num;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      encryption_key_configured: ENCRYPTION_KEY_CONFIGURED,
    });
  });

  // Dashboard overview aggregation
  app.get('/api/overview', (req: Request, res: Response) => {
    const rangeParam = req.query.range === '7d' ? '7d' : '24h';
    const overview = buildOverview(rangeParam);
    res.json(overview);
  });

  // Providers CRUD
  app.get('/api/providers', (_req: Request, res: Response) => {
    const rows = listProvidersStmt.all();
    const providers = rows.map((row) =>
      toProviderPublic(row, {
        running_now: getRunningCount(row.id),
        cooldown_remaining_sec: getCooldownRemainingSec(row.id),
      }),
    );
    res.json({ providers });
  });

  app.post('/api/providers', (req: Request, res: Response) => {
    const parsed = providerPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const data = parsed.data;
    const existing = getProviderBySlugStmt.get(data.slug);
    if (existing) {
      res.status(409).json({
        message: `Slug "${data.slug}" is already in use`,
        fieldErrors: { slug: 'Slug must be unique' },
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const apiKeyEnc = data.api_key ? encryptApiKey(data.api_key) : null;
    const apiKeyHint = data.api_key ? getKeyHint(data.api_key) : null;

    const info = insertProviderStmt.run({
      slug: data.slug,
      name: data.name,
      base_url: data.base_url.replace(/\/+$/, ''),
      api_key_enc: apiKeyEnc,
      api_key_hint: apiKeyHint,
      default_model: data.default_model ?? null,
      monitor_mode: data.monitor_mode,
      quota_config_json: data.quota_config_json ?? null,
      status_url: data.status_url ?? null,
      manual_limit_tokens: data.manual_limit_tokens ?? null,
      manual_limit_rpd: data.manual_limit_rpd ?? null,
      manual_limit_rpm: data.manual_limit_rpm ?? null,
      max_concurrent: data.max_concurrent,
      timeout_sec: data.timeout_sec,
      priority: data.priority,
      ref_input_cost_per_m: data.ref_input_cost_per_m,
      ref_output_cost_per_m: data.ref_output_cost_per_m,
      is_enabled: data.is_enabled ? 1 : 0,
      created_at: nowIso,
      updated_at: nowIso,
    });

    const created = getProviderByIdStmt.get(Number(info.lastInsertRowid));
    if (!created) {
      res.status(500).json({ message: 'Failed to load created provider' });
      return;
    }

    res.status(201).json({
      provider: toProviderPublic(created, { running_now: 0, cooldown_remaining_sec: 0 }),
    });
  });

  app.post('/api/providers/test-draft', async (req: Request, res: Response) => {
    const parsed = testDraftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const { provider_id, base_url, api_key, timeout_sec } = parsed.data;
    let resolvedKey = api_key;

    if (!resolvedKey && provider_id) {
      const existing = getProviderByIdStmt.get(provider_id);
      if (existing) {
        resolvedKey = decryptApiKey(existing.api_key_enc) ?? '';
      }
    }

    if (!resolvedKey) {
      const emptyResult: TestConnectionResult = {
        ok: false,
        status_code: 401,
        latency_ms: 0,
        model_count: null,
        message: '401 · No API key provided',
      };
      res.json(emptyResult);
      return;
    }

    const result = await testUpstreamModels(base_url, resolvedKey, timeout_sec);
    res.json(result);
  });

  app.post('/api/providers/poll-all', async (_req: Request, res: Response) => {
    const rows = listProvidersStmt
      .all()
      .filter((r) => r.monitor_mode === 'api_poll' && r.is_enabled === 1 && r.api_key_enc);

    const results = await Promise.all(rows.map((row) => pollProviderQuota(row)));
    res.json({
      polled_count: results.length,
      succeeded: results.filter((r) => r.ok).length,
      results,
    });
  });

  app.get('/api/providers/:id', (req: Request, res: Response) => {
    const id = parseProviderId(req.params.id);
    if (id === null) {
      res.status(400).json({ message: 'Invalid provider id' });
      return;
    }

    const row = getProviderByIdStmt.get(id);
    if (!row) {
      res.status(404).json({ message: 'Provider not found' });
      return;
    }

    res.json({
      provider: toProviderPublic(row, {
        running_now: getRunningCount(id),
        cooldown_remaining_sec: getCooldownRemainingSec(id),
      }),
    });
  });

  app.patch('/api/providers/:id', (req: Request, res: Response) => {
    const id = parseProviderId(req.params.id);
    if (id === null) {
      res.status(400).json({ message: 'Invalid provider id' });
      return;
    }

    const existing = getProviderByIdStmt.get(id);
    if (!existing) {
      res.status(404).json({ message: 'Provider not found' });
      return;
    }

    const parsed = providerPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const data = parsed.data;
    const nextSlug = data.slug ?? existing.slug;
    if (nextSlug !== existing.slug) {
      const conflict = getProviderBySlugStmt.get(nextSlug);
      if (conflict && conflict.id !== id) {
        res.status(409).json({
          message: `Slug "${nextSlug}" is already in use`,
          fieldErrors: { slug: 'Slug must be unique' },
        });
        return;
      }
    }

    const apiKeyEnc =
      typeof data.api_key === 'string' && data.api_key.length > 0
        ? encryptApiKey(data.api_key)
        : existing.api_key_enc;
    const apiKeyHint =
      typeof data.api_key === 'string' && data.api_key.length > 0
        ? getKeyHint(data.api_key)
        : existing.api_key_hint;
    const nextEnabled = data.is_enabled !== undefined ? (data.is_enabled ? 1 : 0) : existing.is_enabled;

    updateProviderStmt.run({
      id,
      slug: nextSlug,
      name: data.name ?? existing.name,
      base_url: (data.base_url ?? existing.base_url).replace(/\/+$/, ''),
      api_key_enc: apiKeyEnc,
      api_key_hint: apiKeyHint,
      default_model: data.default_model !== undefined ? data.default_model : existing.default_model,
      monitor_mode: data.monitor_mode ?? existing.monitor_mode,
      quota_config_json:
        data.quota_config_json !== undefined ? data.quota_config_json : existing.quota_config_json,
      status_url: data.status_url !== undefined ? data.status_url : existing.status_url,
      manual_limit_tokens:
        data.manual_limit_tokens !== undefined ? data.manual_limit_tokens : existing.manual_limit_tokens,
      manual_limit_rpd:
        data.manual_limit_rpd !== undefined ? data.manual_limit_rpd : existing.manual_limit_rpd,
      manual_limit_rpm:
        data.manual_limit_rpm !== undefined ? data.manual_limit_rpm : existing.manual_limit_rpm,
      max_concurrent: data.max_concurrent ?? existing.max_concurrent,
      timeout_sec: data.timeout_sec ?? existing.timeout_sec,
      priority: data.priority ?? existing.priority,
      ref_input_cost_per_m: data.ref_input_cost_per_m ?? existing.ref_input_cost_per_m,
      ref_output_cost_per_m: data.ref_output_cost_per_m ?? existing.ref_output_cost_per_m,
      is_enabled: nextEnabled,
      updated_at: new Date().toISOString(),
    });

    if (nextEnabled === 0) {
      clearCooldown(id);
    }

    const updated = getProviderByIdStmt.get(id);
    if (!updated) {
      res.status(500).json({ message: 'Failed to load updated provider' });
      return;
    }

    res.json({
      provider: toProviderPublic(updated, {
        running_now: getRunningCount(id),
        cooldown_remaining_sec: getCooldownRemainingSec(id),
      }),
    });
  });

  app.put('/api/providers/:id', (req: Request, res: Response) => {
    const id = parseProviderId(req.params.id);
    if (id === null) {
      res.status(400).json({ message: 'Invalid provider id' });
      return;
    }

    const existing = getProviderByIdStmt.get(id);
    if (!existing) {
      res.status(404).json({ message: 'Provider not found' });
      return;
    }

    const parsed = providerPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    const data = parsed.data;
    const conflict = getProviderBySlugStmt.get(data.slug);
    if (conflict && conflict.id !== id) {
      res.status(409).json({
        message: `Slug "${data.slug}" is already in use`,
        fieldErrors: { slug: 'Slug must be unique' },
      });
      return;
    }

    // Preserve existing encrypted API key when field is left blank during Edit
    const apiKeyEnc = data.api_key ? encryptApiKey(data.api_key) : existing.api_key_enc;
    const apiKeyHint = data.api_key ? getKeyHint(data.api_key) : existing.api_key_hint;

    updateProviderStmt.run({
      id,
      slug: data.slug,
      name: data.name,
      base_url: data.base_url.replace(/\/+$/, ''),
      api_key_enc: apiKeyEnc,
      api_key_hint: apiKeyHint,
      default_model: data.default_model ?? null,
      monitor_mode: data.monitor_mode,
      quota_config_json: data.quota_config_json ?? null,
      status_url: data.status_url ?? null,
      manual_limit_tokens: data.manual_limit_tokens ?? null,
      manual_limit_rpd: data.manual_limit_rpd ?? null,
      manual_limit_rpm: data.manual_limit_rpm ?? null,
      max_concurrent: data.max_concurrent,
      timeout_sec: data.timeout_sec,
      priority: data.priority,
      ref_input_cost_per_m: data.ref_input_cost_per_m,
      ref_output_cost_per_m: data.ref_output_cost_per_m,
      is_enabled: data.is_enabled ? 1 : 0,
      updated_at: new Date().toISOString(),
    });

    if (!data.is_enabled) {
      clearCooldown(id);
    }

    const updated = getProviderByIdStmt.get(id);
    if (!updated) {
      res.status(500).json({ message: 'Failed to load updated provider' });
      return;
    }

    res.json({
      provider: toProviderPublic(updated, {
        running_now: getRunningCount(id),
        cooldown_remaining_sec: getCooldownRemainingSec(id),
      }),
    });
  });

  app.patch('/api/providers/:id/toggle', (req: Request, res: Response) => {
    const id = parseProviderId(req.params.id);
    if (id === null) {
      res.status(400).json({ message: 'Invalid provider id' });
      return;
    }

    const existing = getProviderByIdStmt.get(id);
    if (!existing) {
      res.status(404).json({ message: 'Provider not found' });
      return;
    }

    const parsed = toggleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(formatZodError(parsed.error));
      return;
    }

    toggleProviderStmt.run(parsed.data.is_enabled ? 1 : 0, new Date().toISOString(), id);
    if (!parsed.data.is_enabled) {
      clearCooldown(id);
    }

    const updated = getProviderByIdStmt.get(id);
    if (!updated) {
      res.status(500).json({ message: 'Failed to update provider' });
      return;
    }

    res.json({
      provider: toProviderPublic(updated, {
        running_now: getRunningCount(id),
        cooldown_remaining_sec: getCooldownRemainingSec(id),
      }),
    });
  });

  app.delete('/api/providers/:id', (req: Request, res: Response) => {
    const id = parseProviderId(req.params.id);
    if (id === null) {
      res.status(400).json({ message: 'Invalid provider id' });
      return;
    }

    const info = deleteProviderStmt.run(id);
    if (info.changes === 0) {
      res.status(404).json({ message: 'Provider not found' });
      return;
    }
    clearCooldown(id);
    res.json({ ok: true, id });
  });

  app.post('/api/providers/:id/test', async (req: Request, res: Response) => {
    const id = parseProviderId(req.params.id);
    if (id === null) {
      res.status(400).json({ message: 'Invalid provider id' });
      return;
    }

    const provider = getProviderByIdStmt.get(id);
    if (!provider) {
      res.status(404).json({ message: 'Provider not found' });
      return;
    }

    const apiKey = decryptApiKey(provider.api_key_enc);
    if (!apiKey) {
      const result: TestConnectionResult = {
        ok: false,
        status: 401,
        status_code: 401,
        latency_ms: 0,
        model_count: null,
        message: '401 · No API key configured',
      };
      res.json(result);
      return;
    }

    const result = await testUpstreamModels(
      provider.base_url,
      apiKey,
      Math.min(10, provider.timeout_sec),
      provider,
    );
    res.json(result);
  });

  app.post('/api/providers/:id/poll', async (req: Request, res: Response) => {
    const id = parseProviderId(req.params.id);
    if (id === null) {
      res.status(400).json({ message: 'Invalid provider id' });
      return;
    }

    const provider = getProviderByIdStmt.get(id);
    if (!provider) {
      res.status(404).json({ message: 'Provider not found' });
      return;
    }

    if (provider.monitor_mode !== 'api_poll') {
      res.status(400).json({
        ok: false,
        provider_id: provider.id,
        slug: provider.slug,
        snapshot: null,
        message: 'Provider is not configured for api_poll mode',
      });
      return;
    }

    const result = await pollProviderQuota(provider);
    res.json(result);
  });

  // Paginated request logs with parameterized filters (supports both page and offset)
  app.get('/api/logs', (req: Request, res: Response) => {
    const limitRaw = Number.parseInt(String(req.query.limit ?? '50'), 10);
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(100, limitRaw) : 50;

    let page = 1;
    let offset = 0;
    if (req.query.offset !== undefined) {
      const offsetRaw = Number.parseInt(String(req.query.offset), 10);
      offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;
      page = Math.floor(offset / limit) + 1;
    } else {
      const pageRaw = Number.parseInt(String(req.query.page ?? '1'), 10);
      page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
      offset = (page - 1) * limit;
    }

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    const providerIdRaw = String(req.query.providerId ?? '').trim();
    if (providerIdRaw) {
      const providerId = parseProviderId(providerIdRaw);
      if (providerId !== null) {
        conditions.push('rl.provider_id = ?');
        params.push(providerId);
      }
    }

    const statusFilter = String(req.query.status ?? '').trim();
    if (statusFilter === '2xx') {
      conditions.push('rl.status_code >= 200 AND rl.status_code < 300');
    } else if (statusFilter === '429') {
      conditions.push('rl.status_code = 429');
    } else if (statusFilter === 'non2xx') {
      conditions.push('(rl.status_code < 200 OR rl.status_code >= 300)');
    } else if (statusFilter === '5xx') {
      conditions.push('rl.status_code >= 500');
    } else if (/^\d{3}$/.test(statusFilter)) {
      conditions.push('rl.status_code = ?');
      params.push(Number.parseInt(statusFilter, 10));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRow = db
      .prepare<Array<string | number>, { total: number }>(
        `SELECT COUNT(*) AS total FROM request_logs rl ${whereClause}`,
      )
      .get(...params);

    const total = countRow?.total ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const rows = db
      .prepare<Array<string | number>, RequestLogRow>(
        `SELECT
          rl.id, rl.provider_id, p.name AS provider_name, p.slug AS provider_slug,
          rl.model, rl.endpoint, rl.status_code, rl.is_stream,
          rl.prompt_tokens, rl.completion_tokens, rl.ttft_ms, rl.duration_ms,
          rl.tok_per_sec, rl.error_code, rl.created_at
         FROM request_logs rl
         INNER JOIN providers p ON p.id = rl.provider_id
         ${whereClause}
         ORDER BY rl.created_at DESC, rl.id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset);

    const payload: LogsResponse = {
      page,
      limit,
      total,
      total_pages: totalPages,
      items: rows.map(toRequestLogEntry),
    };
    res.json(payload);
  });

  // OpenAI-compatible Auto-Failover Proxy (/proxy/auto/v1/*)
  app.all('/proxy/auto/v1/*', async (req: Request, res: Response) => {
    const subpath = req.params[0] ?? '';
    await handleAutoFailoverProxy(req, res, subpath);
  });

  // OpenAI-compatible Single-Provider Proxy (/proxy/:slug/v1/*)
  app.all('/proxy/:slug/v1/*', async (req: Request, res: Response) => {
    const slug = req.params.slug ?? '';
    const subpath = req.params[0] ?? '';
    await handleSingleProviderProxy(req, res, slug, subpath);
  });

  // Unknown API or proxy endpoints return JSON 404
  app.use(['/api', '/proxy'], (_req: Request, res: Response) => {
    res.status(404).json({ error: { message: 'Route not found', code: 'not_found' } });
  });

  // Frontend middleware (Vite dev server or static production bundle)
  if (NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtml = path.join(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Production bundle missing. Run npm run build first.');
      }
    });
  }

  const host = process.env.HOST ?? '127.0.0.1';
  app.listen(PORT, host, () => {
    console.log(`AI Quota Hub running at http://${host}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start AI Quota Hub server:', err);
  process.exit(1);
});
