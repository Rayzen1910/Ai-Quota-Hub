import type { Request, Response } from 'express';
import {
  getProviderBySlugStmt,
  insertRequestLogStmt,
  type ProviderRow,
} from './db.ts';
import { decryptApiKey } from './crypto.ts';
import {
  parseRetryAfterSeconds,
  releaseSlot,
  selectAutoFailoverCandidates,
  setCooldown,
  tryAcquireSlot,
} from './failover.ts';
import { captureHeaderQuotaSnapshot } from './quota-parsers.ts';
import { isSafeUpstreamUrl } from './validators.ts';

function sendOpenAiError(res: Response, status: number, message: string, code: string): void {
  if (res.headersSent) return;
  res.status(status).json({
    error: {
      message,
      type: status === 429 ? 'rate_limit_error' : status === 401 ? 'authentication_error' : 'proxy_error',
      code,
    },
  });
}

function buildUpstreamUrl(baseUrl: string, subpath: string, queryString: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedSub = subpath.replace(/^\/+/, '');
  return `${normalizedBase}/${normalizedSub}${queryString}`;
}

function extractUsageFromJson(obj: unknown): { promptTokens: number; completionTokens: number } | null {
  if (!obj || typeof obj !== 'object') return null;
  const record = obj as Record<string, unknown>;
  const usage = record['usage'];
  if (!usage || typeof usage !== 'object') return null;
  const u = usage as Record<string, unknown>;
  const prompt = typeof u['prompt_tokens'] === 'number' ? Math.round(u['prompt_tokens']) : 0;
  const completion = typeof u['completion_tokens'] === 'number' ? Math.round(u['completion_tokens']) : 0;
  if (prompt === 0 && completion === 0) return null;
  return { promptTokens: prompt, completionTokens: completion };
}

function extractErrorCodeFromBody(rawText: string, status: number): string {
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (parsed && typeof parsed === 'object') {
      const errField = (parsed as Record<string, unknown>)['error'];
      if (errField && typeof errField === 'object') {
        const code = (errField as Record<string, unknown>)['code'];
        if (typeof code === 'string' && code.length > 0) return code.slice(0, 80);
        const type = (errField as Record<string, unknown>)['type'];
        if (typeof type === 'string' && type.length > 0) return type.slice(0, 80);
      }
    }
  } catch {
    // Non-JSON error body
  }
  return `http_${status}`;
}

interface ForwardAttemptResult {
  handled: boolean;
  shouldFailover: boolean;
  statusCode: number;
  errorMessage?: string;
}

async function executeUpstreamAttempt(
  provider: ProviderRow,
  req: Request,
  res: Response,
  subpath: string,
  allowFailover: boolean,
): Promise<ForwardAttemptResult> {
  const startedAt = Date.now();
  const endpointLabel = `/${subpath.replace(/^\/+/, '')}`;
  const reqBody =
    req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH'
      ? (req.body as Record<string, unknown> | undefined)
      : undefined;

  const model =
    reqBody && typeof reqBody['model'] === 'string' && reqBody['model'].trim().length > 0
      ? reqBody['model'].trim()
      : provider.default_model;
  const isStream = Boolean(reqBody && reqBody['stream'] === true);

  const apiKey = decryptApiKey(provider.api_key_enc);
  if (!apiKey) {
    insertRequestLogStmt.run({
      provider_id: provider.id,
      model,
      endpoint: endpointLabel,
      status_code: 401,
      is_stream: isStream ? 1 : 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      ttft_ms: null,
      duration_ms: Date.now() - startedAt,
      tok_per_sec: null,
      error_code: 'missing_api_key',
      created_at: new Date().toISOString(),
    });
    if (!allowFailover) {
      sendOpenAiError(res, 401, `No valid API key configured for provider "${provider.slug}"`, 'missing_api_key');
      return { handled: true, shouldFailover: false, statusCode: 401 };
    }
    return { handled: false, shouldFailover: true, statusCode: 401, errorMessage: 'Missing API key' };
  }

  const acquired = tryAcquireSlot(provider.id, provider.max_concurrent);
  if (!acquired) {
    insertRequestLogStmt.run({
      provider_id: provider.id,
      model,
      endpoint: endpointLabel,
      status_code: 429,
      is_stream: isStream ? 1 : 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      ttft_ms: null,
      duration_ms: Date.now() - startedAt,
      tok_per_sec: null,
      error_code: 'max_concurrent_reached',
      created_at: new Date().toISOString(),
    });
    if (!allowFailover) {
      sendOpenAiError(
        res,
        429,
        `Concurrency limit reached (${provider.max_concurrent}) for provider "${provider.slug}"`,
        'max_concurrent_reached',
      );
      return { handled: true, shouldFailover: false, statusCode: 429 };
    }
    return { handled: false, shouldFailover: true, statusCode: 429, errorMessage: 'Concurrency limit reached' };
  }

  const queryIndex = req.originalUrl.indexOf('?');
  const queryString = queryIndex >= 0 ? req.originalUrl.slice(queryIndex) : '';
  const targetUrl = buildUpstreamUrl(provider.base_url, subpath, queryString);
  const urlCheck = isSafeUpstreamUrl(targetUrl);

  if (!urlCheck.ok) {
    releaseSlot(provider.id);
    insertRequestLogStmt.run({
      provider_id: provider.id,
      model,
      endpoint: endpointLabel,
      status_code: 400,
      is_stream: isStream ? 1 : 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      ttft_ms: null,
      duration_ms: Date.now() - startedAt,
      tok_per_sec: null,
      error_code: 'invalid_base_url',
      created_at: new Date().toISOString(),
    });
    sendOpenAiError(res, 400, urlCheck.reason, 'invalid_base_url');
    return { handled: true, shouldFailover: false, statusCode: 400 };
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(10, Math.min(900, provider.timeout_sec)) * 1000;
  const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

  const onClientClose = () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  };
  res.on('close', onClientClose);

  try {
    const forwardHeaders: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
    };
    const contentType = req.headers['content-type'];
    if (typeof contentType === 'string') {
      forwardHeaders['Content-Type'] = contentType;
    } else if (reqBody !== undefined) {
      forwardHeaders['Content-Type'] = 'application/json';
    }
    const acceptHeader = req.headers['accept'];
    if (typeof acceptHeader === 'string') {
      forwardHeaders['Accept'] = acceptHeader;
    }

    const normalizedEndpoint = endpointLabel.replace(/\/+$/, '');
    const isChatCompletions =
      normalizedEndpoint === '/chat/completions' ||
      normalizedEndpoint.endsWith('/chat/completions');
    const shouldInjectUsageOption =
      req.method === 'POST' &&
      isStream &&
      isChatCompletions &&
      reqBody !== undefined &&
      reqBody !== null &&
      typeof reqBody === 'object' &&
      !Array.isArray(reqBody) &&
      !('stream_options' in reqBody);
    const outgoingBody = shouldInjectUsageOption
      ? { ...reqBody, stream_options: { include_usage: true } }
      : reqBody;

    const upstreamRes = await fetch(urlCheck.url.toString(), {
      method: req.method,
      headers: forwardHeaders,
      body: outgoingBody !== undefined ? JSON.stringify(outgoingBody) : undefined,
      signal: controller.signal,
    });

    // Capture header_track quota headers immediately if configured
    try {
      captureHeaderQuotaSnapshot(provider, upstreamRes.headers);
    } catch {
      // Never break proxy response on quota parser error
    }

    // Handle failover-eligible status codes before first byte is flushed
    const isFailoverStatus =
      upstreamRes.status === 429 || upstreamRes.status === 502 || upstreamRes.status === 503;

    if (isFailoverStatus) {
      const defaultCooldown = upstreamRes.status === 429 ? 60 : 30;
      const cooldownSec = parseRetryAfterSeconds(upstreamRes.headers.get('retry-after'), defaultCooldown);
      setCooldown(provider.id, cooldownSec);

      const errText = await upstreamRes.text().catch(() => '');
      const errCode = extractErrorCodeFromBody(errText, upstreamRes.status);

      insertRequestLogStmt.run({
        provider_id: provider.id,
        model,
        endpoint: endpointLabel,
        status_code: upstreamRes.status,
        is_stream: isStream ? 1 : 0,
        prompt_tokens: 0,
        completion_tokens: 0,
        ttft_ms: null,
        duration_ms: Date.now() - startedAt,
        tok_per_sec: null,
        error_code: errCode,
        created_at: new Date().toISOString(),
      });

      if (allowFailover) {
        return {
          handled: false,
          shouldFailover: true,
          statusCode: upstreamRes.status,
          errorMessage: errCode,
        };
      }

      res.status(upstreamRes.status);
      const upstreamContentType = upstreamRes.headers.get('content-type');
      res.setHeader('Content-Type', upstreamContentType ?? 'application/json');
      res.setHeader('X-Proxy-Provider', provider.slug);
      res.send(errText);
      return { handled: true, shouldFailover: false, statusCode: upstreamRes.status };
    }

    // Pass through non-streaming JSON or error responses
    const upstreamContentType = upstreamRes.headers.get('content-type') ?? 'application/json';
    const isSseResponse = upstreamContentType.includes('text/event-stream') || isStream;

    if (!isSseResponse || !upstreamRes.ok || !upstreamRes.body) {
      const bodyText = await upstreamRes.text();
      const durationMs = Math.max(1, Date.now() - startedAt);
      let promptTokens = 0;
      let completionTokens = 0;
      let errorCode: string | null = null;

      if (upstreamRes.ok) {
        try {
          const parsed: unknown = JSON.parse(bodyText);
          const usage = extractUsageFromJson(parsed);
          if (usage) {
            promptTokens = usage.promptTokens;
            completionTokens = usage.completionTokens;
          }
        } catch {
          // Non-JSON 200 payload
        }
      } else {
        errorCode = extractErrorCodeFromBody(bodyText, upstreamRes.status);
      }

      const tokPerSec =
        completionTokens > 0 && durationMs > 0
          ? Number((completionTokens / (durationMs / 1000)).toFixed(2))
          : null;

      insertRequestLogStmt.run({
        provider_id: provider.id,
        model,
        endpoint: endpointLabel,
        status_code: upstreamRes.status,
        is_stream: 0,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
        ttft_ms: durationMs,
        duration_ms: durationMs,
        tok_per_sec: tokPerSec,
        error_code: errorCode,
        created_at: new Date().toISOString(),
      });

      res.status(upstreamRes.status);
      res.setHeader('Content-Type', upstreamContentType);
      res.setHeader('X-Proxy-Provider', provider.slug);
      res.send(bodyText);
      return { handled: true, shouldFailover: false, statusCode: upstreamRes.status };
    }

    // Direct SSE pass-through streaming without full-body buffering
    res.status(upstreamRes.status);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('X-Proxy-Provider', provider.slug);
    res.flushHeaders();

    const reader = upstreamRes.body.getReader();
    const decoder = new TextDecoder();
    let sseRemainder = '';
    let firstByteTime: number | null = null;
    let promptTokens = 0;
    let completionTokens = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        if (firstByteTime === null) {
          firstByteTime = Date.now();
        }
        res.write(value);

        // Incrementally scan lines only to extract usage tokens from SSE events
        sseRemainder += decoder.decode(value, { stream: true });
        const lines = sseRemainder.split(/\r?\n/);
        sseRemainder = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr || payloadStr === '[DONE]') continue;
          if (payloadStr.includes('"usage"')) {
            try {
              const parsed: unknown = JSON.parse(payloadStr);
              const usage = extractUsageFromJson(parsed);
              if (usage) {
                promptTokens = usage.promptTokens;
                completionTokens = usage.completionTokens;
              }
            } catch {
              // Ignore malformed partial SSE frames
            }
          }
        }
      }
    }

    res.end();

    const finishedAt = Date.now();
    const durationMs = Math.max(1, finishedAt - startedAt);
    const ttftMs = firstByteTime !== null ? Math.max(1, firstByteTime - startedAt) : durationMs;
    const streamGenSec = firstByteTime !== null ? Math.max(0.05, (finishedAt - firstByteTime) / 1000) : durationMs / 1000;
    const tokPerSec =
      completionTokens > 0 ? Number((completionTokens / streamGenSec).toFixed(2)) : null;

    insertRequestLogStmt.run({
      provider_id: provider.id,
      model,
      endpoint: endpointLabel,
      status_code: upstreamRes.status,
      is_stream: 1,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      ttft_ms: ttftMs,
      duration_ms: durationMs,
      tok_per_sec: tokPerSec,
      error_code: null,
      created_at: new Date().toISOString(),
    });

    return { handled: true, shouldFailover: false, statusCode: upstreamRes.status };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const statusCode = isAbort ? 504 : 502;
    const errorCode = isAbort ? 'upstream_timeout' : 'upstream_unreachable';
    const message = err instanceof Error ? err.message : 'Upstream connection failed';

    insertRequestLogStmt.run({
      provider_id: provider.id,
      model,
      endpoint: endpointLabel,
      status_code: statusCode,
      is_stream: isStream ? 1 : 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      ttft_ms: null,
      duration_ms: Date.now() - startedAt,
      tok_per_sec: null,
      error_code: errorCode,
      created_at: new Date().toISOString(),
    });

    if (!res.headersSent) {
      if (allowFailover) {
        setCooldown(provider.id, 30);
        return { handled: false, shouldFailover: true, statusCode, errorMessage: message };
      }
      sendOpenAiError(res, statusCode, message, errorCode);
    } else if (!res.writableEnded) {
      res.end();
    }

    return { handled: true, shouldFailover: false, statusCode };
  } finally {
    res.off('close', onClientClose);
    clearTimeout(timeoutHandle);
    releaseSlot(provider.id);
  }
}

export async function handleSingleProviderProxy(req: Request, res: Response, slug: string, subpath: string): Promise<void> {
  const provider = getProviderBySlugStmt.get(slug.toLowerCase());
  if (!provider) {
    sendOpenAiError(res, 404, `Provider "${slug}" not found`, 'provider_not_found');
    return;
  }
  if (provider.is_enabled !== 1) {
    sendOpenAiError(res, 403, `Provider "${slug}" is currently disabled`, 'provider_disabled');
    return;
  }
  await executeUpstreamAttempt(provider, req, res, subpath, false);
}

export async function handleAutoFailoverProxy(req: Request, res: Response, subpath: string): Promise<void> {
  const candidates = selectAutoFailoverCandidates();
  if (candidates.length === 0) {
    sendOpenAiError(
      res,
      503,
      'No enabled provider with an API key is currently available (check cooldowns and concurrency limits).',
      'no_available_provider',
    );
    return;
  }

  let lastStatus = 503;
  let lastMessage = 'All candidate providers failed';

  for (const candidate of candidates) {
    const result = await executeUpstreamAttempt(candidate, req, res, subpath, true);
    if (result.handled || !result.shouldFailover) {
      return;
    }
    lastStatus = result.statusCode;
    lastMessage = result.errorMessage ?? lastMessage;
  }

  sendOpenAiError(
    res,
    lastStatus,
    `Auto-failover exhausted ${candidates.length} provider(s): ${lastMessage}`,
    'failover_exhausted',
  );
}
