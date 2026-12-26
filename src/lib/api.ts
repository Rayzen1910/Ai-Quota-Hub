import type {
  LogsResponse,
  OverviewResponse,
  PollResult,
  ProviderFormPayload,
  ProviderPublic,
  TestConnectionResult,
} from '../types/quota';

export class ApiError extends Error {
  status: number;
  fieldErrors: Record<string, string>;

  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const obj = (data && typeof data === 'object' ? data : {}) as {
      message?: string;
      error?: { message?: string };
      fieldErrors?: Record<string, string>;
    };
    const msg = obj.message ?? obj.error?.message ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, obj.fieldErrors ?? {});
  }

  return data as T;
}

export function fetchOverview(range: '24h' | '7d'): Promise<OverviewResponse> {
  return requestJson<OverviewResponse>(`/api/overview?range=${encodeURIComponent(range)}`);
}

export function fetchProviders(): Promise<{ providers: ProviderPublic[] }> {
  return requestJson<{ providers: ProviderPublic[] }>('/api/providers');
}

export function createProvider(payload: ProviderFormPayload): Promise<{ provider: ProviderPublic }> {
  return requestJson<{ provider: ProviderPublic }>('/api/providers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateProvider(
  id: number,
  payload: ProviderFormPayload,
): Promise<{ provider: ProviderPublic }> {
  return requestJson<{ provider: ProviderPublic }>(`/api/providers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function toggleProvider(id: number, isEnabled: boolean): Promise<{ provider: ProviderPublic }> {
  return requestJson<{ provider: ProviderPublic }>(`/api/providers/${id}/toggle`, {
    method: 'PATCH',
    body: JSON.stringify({ is_enabled: isEnabled }),
  });
}

export function deleteProvider(id: number): Promise<{ ok: boolean; id: number }> {
  return requestJson<{ ok: boolean; id: number }>(`/api/providers/${id}`, {
    method: 'DELETE',
  });
}

export function testProviderConnection(id: number): Promise<TestConnectionResult> {
  return requestJson<TestConnectionResult>(`/api/providers/${id}/test`, {
    method: 'POST',
  });
}

export function testDraftConnection(payload: {
  provider_id?: number;
  base_url: string;
  api_key?: string;
  timeout_sec?: number;
}): Promise<TestConnectionResult> {
  return requestJson<TestConnectionResult>('/api/providers/test-draft', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function pollProvider(id: number): Promise<PollResult> {
  return requestJson<PollResult>(`/api/providers/${id}/poll`, {
    method: 'POST',
  });
}

export function pollAllProviders(): Promise<{
  polled_count: number;
  succeeded: number;
  results: PollResult[];
}> {
  return requestJson('/api/providers/poll-all', {
    method: 'POST',
  });
}

export function fetchLogs(params: {
  page: number;
  limit?: number;
  providerId?: string;
  status?: string;
}): Promise<LogsResponse> {
  const qs = new URLSearchParams();
  qs.set('page', String(params.page));
  qs.set('limit', String(params.limit ?? 50));
  if (params.providerId) qs.set('providerId', params.providerId);
  if (params.status) qs.set('status', params.status);
  return requestJson<LogsResponse>(`/api/logs?${qs.toString()}`);
}
