import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import type { MonitorMode, ProviderFormPayload, ProviderPublic } from '../types/quota';
import { ApiError, testDraftConnection } from '../lib/api';

const MODE_TEMPLATES: Record<MonitorMode, string> = {
  api_poll: JSON.stringify(
    {
      endpoint: 'https://openrouter.ai/api/v1/key',
      limit_path: 'data.limit',
      used_path: 'data.usage',
      remaining_path: 'data.limit_remaining',
      reset_schedule: 'Monthly',
      unit: 'usd',
    },
    null,
    2,
  ),
  header_track: JSON.stringify(
    {
      remaining_tokens_header: 'x-ratelimit-remaining-tokens',
      limit_tokens_header: 'x-ratelimit-limit-tokens',
      reset_at_header: 'x-ratelimit-reset-tokens',
      reset_schedule: 'UTC 00:00',
      unit: 'tokens',
    },
    null,
    2,
  ),
  usage_local: JSON.stringify(
    {
      reset_schedule: 'UTC 00:00',
      unit: 'tokens',
    },
    null,
    2,
  ),
};

interface ProviderModalProps {
  open: boolean;
  editingProvider: ProviderPublic | null;
  onClose: () => void;
  onSave: (payload: ProviderFormPayload, editingId: number | null) => Promise<void>;
}

export function ProviderModal({
  open,
  editingProvider,
  onClose,
  onSave,
}: ProviderModalProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [revealKey, setRevealKey] = useState(false);
  const [defaultModel, setDefaultModel] = useState('');
  const [statusUrl, setStatusUrl] = useState('');
  const [monitorMode, setMonitorMode] = useState<MonitorMode>('header_track');
  const [quotaConfigJson, setQuotaConfigJson] = useState(MODE_TEMPLATES.header_track);
  const [manualLimitTokens, setManualLimitTokens] = useState('');
  const [manualLimitRpd, setManualLimitRpd] = useState('');
  const [manualLimitRpm, setManualLimitRpm] = useState('');
  const [maxConcurrent, setMaxConcurrent] = useState('5');
  const [timeoutSec, setTimeoutSec] = useState('120');
  const [priority, setPriority] = useState('10');
  const [refInputCost, setRefInputCost] = useState('0.15');
  const [refOutputCost, setRefOutputCost] = useState('0.60');
  const [isEnabled, setIsEnabled] = useState(true);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [testStatus, setTestStatus] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setFieldErrors({});
    setTestStatus(null);
    setRevealKey(false);
    setApiKey('');

    if (editingProvider) {
      setName(editingProvider.name);
      setSlug(editingProvider.slug);
      setBaseUrl(editingProvider.base_url);
      setDefaultModel(editingProvider.default_model ?? '');
      setStatusUrl(editingProvider.status_url ?? '');
      setMonitorMode(editingProvider.monitor_mode);
      setQuotaConfigJson(
        editingProvider.quota_config_json ?? MODE_TEMPLATES[editingProvider.monitor_mode],
      );
      setManualLimitTokens(
        editingProvider.manual_limit_tokens !== null
          ? String(editingProvider.manual_limit_tokens)
          : '',
      );
      setManualLimitRpd(
        editingProvider.manual_limit_rpd !== null ? String(editingProvider.manual_limit_rpd) : '',
      );
      setManualLimitRpm(
        editingProvider.manual_limit_rpm !== null ? String(editingProvider.manual_limit_rpm) : '',
      );
      setMaxConcurrent(String(editingProvider.max_concurrent));
      setTimeoutSec(String(editingProvider.timeout_sec));
      setPriority(String(editingProvider.priority));
      setRefInputCost(String(editingProvider.ref_input_cost_per_m));
      setRefOutputCost(String(editingProvider.ref_output_cost_per_m));
      setIsEnabled(editingProvider.is_enabled);
    } else {
      setName('');
      setSlug('');
      setBaseUrl('https://');
      setDefaultModel('');
      setStatusUrl('');
      setMonitorMode('usage_local');
      setQuotaConfigJson(MODE_TEMPLATES.usage_local);
      setManualLimitTokens('');
      setManualLimitRpd('');
      setManualLimitRpm('');
      setMaxConcurrent('5');
      setTimeoutSec('120');
      setPriority('10');
      setRefInputCost('0.15');
      setRefOutputCost('0.60');
      setIsEnabled(true);
    }
  }, [open, editingProvider]);

  if (!open) return null;

  let isJsonValid = true;
  if (quotaConfigJson.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(quotaConfigJson);
      isJsonValid = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed);
    } catch {
      isJsonValid = false;
    }
  }

  const handleSelectMode = (nextMode: MonitorMode) => {
    setMonitorMode(nextMode);
    if (!editingProvider || quotaConfigJson.trim() === '' || quotaConfigJson === MODE_TEMPLATES[monitorMode]) {
      setQuotaConfigJson(MODE_TEMPLATES[nextMode]);
    }
  };

  const handleTestDraft = async () => {
    setTesting(true);
    setTestStatus(null);
    try {
      const result = await testDraftConnection({
        provider_id: editingProvider?.id,
        base_url: baseUrl.trim(),
        api_key: apiKey.trim() || undefined,
        timeout_sec: 15,
      });
      setTestStatus({ ok: result.ok, message: result.message });
    } catch (err) {
      setTestStatus({
        ok: false,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    if (!isJsonValid) {
      setFieldErrors({ quota_config_json: 'Must be a valid JSON object' });
      return;
    }

    const payload: ProviderFormPayload = {
      name: name.trim(),
      slug: slug.trim().toLowerCase(),
      base_url: baseUrl.trim(),
      api_key: apiKey.trim() || undefined,
      default_model: defaultModel.trim() || null,
      monitor_mode: monitorMode,
      quota_config_json: quotaConfigJson.trim() || null,
      status_url: statusUrl.trim() || null,
      manual_limit_tokens: manualLimitTokens.trim() ? Number(manualLimitTokens) : null,
      manual_limit_rpd: manualLimitRpd.trim() ? Number(manualLimitRpd) : null,
      manual_limit_rpm: manualLimitRpm.trim() ? Number(manualLimitRpm) : null,
      max_concurrent: Number(maxConcurrent) || 5,
      timeout_sec: Number(timeoutSec) || 120,
      priority: Number(priority) || 100,
      ref_input_cost_per_m: Number(refInputCost) || 0,
      ref_output_cost_per_m: Number(refOutputCost) || 0,
      is_enabled: isEnabled,
    };

    setSaving(true);
    try {
      await onSave(payload, editingProvider?.id ?? null);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError(err instanceof Error ? err.message : 'Failed to save provider');
      }
    } finally {
      setSaving(false);
    }
  };

  const previewSlug = slug.trim().toLowerCase() || '{slug}';

  const modeCards: Array<{ id: MonitorMode; title: string; desc: string }> = [
    { id: 'api_poll', title: 'api_poll', desc: 'Fetch endpoint' },
    { id: 'header_track', title: 'header_track', desc: 'Read HTTP headers' },
    { id: 'usage_local', title: 'usage_local', desc: 'Count tokens locally' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <div
        className="fixed inset-0 bg-surface/80 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="provider-modal-title"
        aria-describedby="provider-modal-subtitle"
        className="relative z-10 w-full max-w-[640px] bg-surface-card border border-border rounded-xl shadow-2xl flex flex-col overflow-hidden"
      >
        {/* 1. Header */}
        <header className="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 border-b border-border bg-surface-card">
          <div className="flex flex-col gap-1 min-w-0">
            <h2 id="provider-modal-title" className="text-lg font-semibold text-on-surface truncate">
              {editingProvider ? `Edit Provider — ${editingProvider.name}` : 'Add Provider'}
            </h2>
            <p id="provider-modal-subtitle" className="text-xs text-on-surface-muted">
              Route activates immediately at{' '}
              <code className="font-mono text-on-surface">/proxy/{previewSlug}/v1</code> without
              restarting.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface-elevated text-on-surface-muted border border-border hover:text-on-surface hover:border-border-strong transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        {/* 2. Scrollable Form Body */}
        <form
          id="provider-editor-form"
          onSubmit={handleSubmit}
          className="px-5 sm:px-6 py-5 flex flex-col gap-6 max-h-[68vh] overflow-y-auto"
        >
          {formError && (
            <div className="px-3.5 py-2.5 rounded-md bg-rose-subtle border border-rose/40 text-xs text-on-rose-subtle flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {/* Section A — Identity & Endpoint */}
          <fieldset className="flex flex-col gap-4">
            <legend className="text-xs font-semibold text-on-surface-muted mb-3">
              Section A — Identity &amp; Endpoint
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="provider-name" className="text-xs font-medium text-on-surface">
                  Name
                </label>
                <input
                  id="provider-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!editingProvider && !slug) {
                      setSlug(
                        e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, ''),
                      );
                    }
                  }}
                  placeholder="e.g. 100milionseek"
                  className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface placeholder:text-on-surface-muted text-xs focus:outline-none focus:border-border-strong"
                />
                {fieldErrors.name && (
                  <p className="text-[11px] text-on-rose-subtle">{fieldErrors.name}</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="provider-slug" className="text-xs font-medium text-on-surface">
                  Slug
                </label>
                <div className="flex items-center rounded-md bg-surface-elevated border border-border focus-within:border-border-strong overflow-hidden">
                  <span className="font-mono text-xs px-2.5 py-2 bg-surface border-r border-border text-on-surface-muted shrink-0">
                    /proxy/
                  </span>
                  <input
                    id="provider-slug"
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="100milionseek"
                    className="w-full px-2.5 py-2 bg-transparent border-0 text-on-surface placeholder:text-on-surface-muted font-mono text-xs focus:outline-none"
                  />
                </div>
                {fieldErrors.slug && (
                  <p className="text-[11px] text-on-rose-subtle">{fieldErrors.slug}</p>
                )}
              </div>

              <div className="sm:col-span-2 flex flex-col gap-1.5">
                <label htmlFor="base-url" className="text-xs font-medium text-on-surface">
                  Base URL
                </label>
                <input
                  id="base-url"
                  type="url"
                  required
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  className={`w-full px-3 py-2 rounded-md bg-surface-elevated border text-on-surface placeholder:text-on-surface-muted font-mono text-xs focus:outline-none ${
                    fieldErrors.base_url
                      ? 'border-rose focus:border-rose'
                      : 'border-border focus:border-border-strong'
                  }`}
                />
                {fieldErrors.base_url && (
                  <p className="text-[11px] text-on-rose-subtle flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" aria-hidden="true" />
                    <span>{fieldErrors.base_url}</span>
                  </p>
                )}
              </div>

              <div className="sm:col-span-2 flex flex-col gap-1.5">
                <label htmlFor="api-key" className="text-xs font-medium text-on-surface">
                  API Key
                </label>
                <div className="relative flex items-center">
                  <input
                    id="api-key"
                    type={revealKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      editingProvider?.has_api_key && editingProvider.api_key_hint
                        ? `Saved (••••${editingProvider.api_key_hint}) — leave blank to keep`
                        : 'sk-...'
                    }
                    className="w-full pl-3 pr-10 py-2 rounded-md bg-surface-elevated border border-border text-on-surface placeholder:text-on-surface-muted font-mono text-xs focus:outline-none focus:border-border-strong"
                  />
                  <button
                    type="button"
                    onClick={() => setRevealKey((r) => !r)}
                    aria-label={revealKey ? 'Hide API key' : 'Reveal API key'}
                    className="absolute right-2 inline-flex items-center justify-center w-7 h-7 rounded-xs text-on-surface-muted hover:text-on-surface transition-colors"
                  >
                    {revealKey ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-on-surface-muted">
                  Encrypted locally on the server with AES-256-GCM. Leave blank when editing to keep
                  the existing key.
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="default-model" className="text-xs font-medium text-on-surface">
                  Default Model
                </label>
                <input
                  id="default-model"
                  type="text"
                  value={defaultModel}
                  onChange={(e) => setDefaultModel(e.target.value)}
                  placeholder="deepseek-v4.1-flash-free"
                  className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface placeholder:text-on-surface-muted font-mono text-xs focus:outline-none focus:border-border-strong"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="status-url" className="text-xs font-medium text-on-surface">
                  Status URL <span className="text-on-surface-muted font-normal">(optional)</span>
                </label>
                <input
                  id="status-url"
                  type="text"
                  value={statusUrl}
                  onChange={(e) => setStatusUrl(e.target.value)}
                  placeholder="https://api.example.com/health"
                  className={`w-full px-3 py-2 rounded-md bg-surface-elevated border text-on-surface placeholder:text-on-surface-muted font-mono text-xs focus:outline-none ${
                    fieldErrors.status_url
                      ? 'border-rose focus:border-rose'
                      : 'border-border focus:border-border-strong'
                  }`}
                />
                {fieldErrors.status_url && (
                  <p className="text-[11px] text-on-rose-subtle flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" aria-hidden="true" />
                    <span>{fieldErrors.status_url}</span>
                  </p>
                )}
              </div>
            </div>
          </fieldset>

          <hr className="border-border" />

          {/* Section B — Quota Monitoring Mode */}
          <fieldset className="flex flex-col gap-4">
            <legend className="text-xs font-semibold text-on-surface-muted mb-3">
              Section B — Quota Monitoring Mode
            </legend>

            <div role="radiogroup" aria-label="Quota monitoring mode" className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {modeCards.map((card) => {
                const active = monitorMode === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleSelectMode(card.id)}
                    className={`text-left rounded-md p-3 border flex flex-col gap-1 transition-colors duration-100 ${
                      active
                        ? 'bg-emerald-subtle/40 border-emerald'
                        : 'bg-surface-elevated border-border hover:border-border-strong'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`font-mono text-xs ${
                          active ? 'text-on-emerald-subtle' : 'text-on-surface'
                        }`}
                      >
                        {card.title}
                      </span>
                      <span
                        className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                          active ? 'border-emerald bg-emerald' : 'border-border-strong'
                        }`}
                      >
                        {active && <span className="w-1.5 h-1.5 rounded-full bg-on-primary" />}
                      </span>
                    </div>
                    <span
                      className={`text-xs ${
                        active ? 'text-on-surface' : 'text-on-surface-muted'
                      }`}
                    >
                      {card.desc}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="quota-json" className="text-xs font-medium text-on-surface">
                  Quota Config JSON
                </label>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                    isJsonValid ? 'text-on-emerald-subtle' : 'text-on-rose-subtle'
                  }`}
                >
                  {isJsonValid ? (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{isJsonValid ? 'Valid JSON' : 'Invalid JSON'}</span>
                </span>
              </div>
              <textarea
                id="quota-json"
                rows={5}
                spellCheck={false}
                value={quotaConfigJson}
                onChange={(e) => setQuotaConfigJson(e.target.value)}
                className={`w-full px-3 py-2.5 rounded-md bg-surface-elevated border text-on-surface font-mono text-xs leading-relaxed focus:outline-none ${
                  !isJsonValid || fieldErrors.quota_config_json
                    ? 'border-rose focus:border-rose'
                    : 'border-border focus:border-border-strong'
                }`}
              />
              {fieldErrors.quota_config_json && (
                <p className="text-[11px] text-on-rose-subtle">{fieldErrors.quota_config_json}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="token-limit" className="text-xs font-medium text-on-surface">
                  Token Limit
                </label>
                <input
                  id="token-limit"
                  type="number"
                  min={0}
                  value={manualLimitTokens}
                  onChange={(e) => setManualLimitTokens(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface placeholder:text-on-surface-muted font-mono text-xs tabular-nums focus:outline-none focus:border-border-strong"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rpd-limit" className="text-xs font-medium text-on-surface">
                  RPD Limit
                </label>
                <input
                  id="rpd-limit"
                  type="number"
                  min={0}
                  value={manualLimitRpd}
                  onChange={(e) => setManualLimitRpd(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface placeholder:text-on-surface-muted font-mono text-xs tabular-nums focus:outline-none focus:border-border-strong"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rpm-limit" className="text-xs font-medium text-on-surface">
                  RPM Limit
                </label>
                <input
                  id="rpm-limit"
                  type="number"
                  min={0}
                  value={manualLimitRpm}
                  onChange={(e) => setManualLimitRpm(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface placeholder:text-on-surface-muted font-mono text-xs tabular-nums focus:outline-none focus:border-border-strong"
                />
              </div>
            </div>
          </fieldset>

          <hr className="border-border" />

          {/* Section C — Runtime & Failover */}
          <fieldset className="flex flex-col gap-4">
            <legend className="text-xs font-semibold text-on-surface-muted mb-3">
              Section C — Runtime &amp; Failover
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="max-concurrent" className="text-xs font-medium text-on-surface">
                  Max Concurrent
                </label>
                <input
                  id="max-concurrent"
                  type="number"
                  min={1}
                  max={200}
                  value={maxConcurrent}
                  onChange={(e) => setMaxConcurrent(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface font-mono text-xs tabular-nums focus:outline-none focus:border-border-strong"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="timeout-sec" className="text-xs font-medium text-on-surface">
                  Timeout (sec)
                </label>
                <input
                  id="timeout-sec"
                  type="number"
                  min={10}
                  max={900}
                  value={timeoutSec}
                  onChange={(e) => setTimeoutSec(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface font-mono text-xs tabular-nums focus:outline-none focus:border-border-strong"
                />
                {fieldErrors.timeout_sec && (
                  <p className="text-[11px] text-on-rose-subtle">{fieldErrors.timeout_sec}</p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="priority-order" className="text-xs font-medium text-on-surface">
                  Priority
                </label>
                <input
                  id="priority-order"
                  type="number"
                  min={1}
                  max={9999}
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface font-mono text-xs tabular-nums focus:outline-none focus:border-border-strong"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs text-on-surface-muted">
                Reference pricing for &ldquo;Saved so far ($)&rdquo;
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="price-input" className="text-xs font-medium text-on-surface">
                    Input $/1M
                  </label>
                  <input
                    id="price-input"
                    type="number"
                    step="0.01"
                    min={0}
                    value={refInputCost}
                    onChange={(e) => setRefInputCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface font-mono text-xs tabular-nums focus:outline-none focus:border-border-strong"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="price-output" className="text-xs font-medium text-on-surface">
                    Output $/1M
                  </label>
                  <input
                    id="price-output"
                    type="number"
                    step="0.01"
                    min={0}
                    value={refOutputCost}
                    onChange={(e) => setRefOutputCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-md bg-surface-elevated border border-border text-on-surface font-mono text-xs tabular-nums focus:outline-none focus:border-border-strong"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-md bg-surface-elevated border border-border">
              <span id="enable-switch-label" className="text-xs text-on-surface">
                Enable provider for proxy &amp; auto-failover
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={isEnabled}
                aria-labelledby="enable-switch-label"
                onClick={() => setIsEnabled((prev) => !prev)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-100 ${
                  isEnabled ? 'bg-emerald' : 'bg-surface border border-border'
                }`}
              >
                <span
                  className={`inline-block rounded-full transition-transform duration-100 ${
                    isEnabled
                      ? 'h-4 w-4 translate-x-4 bg-on-primary'
                      : 'h-3.5 w-3.5 translate-x-0 bg-on-surface-muted'
                  }`}
                />
              </button>
            </div>
          </fieldset>
        </form>

        {/* 3. Sticky Footer */}
        <footer className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 sm:px-6 py-4 border-t border-border bg-surface-card">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={handleTestDraft}
              disabled={testing}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-surface-elevated text-on-surface border border-border hover:border-border-strong disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <Activity className="w-3.5 h-3.5 text-on-surface-muted" aria-hidden="true" />
              <span className="text-xs font-medium">
                {testing ? 'Testing...' : 'Test Connection'}
              </span>
            </button>
            <span
              className={`font-mono text-xs tabular-nums truncate ${
                testStatus
                  ? testStatus.ok
                    ? 'text-on-emerald-subtle'
                    : 'text-on-amber-subtle'
                  : 'text-on-surface-muted'
              }`}
            >
              {testStatus ? testStatus.message : 'Not tested'}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-md text-xs font-medium text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="provider-editor-form"
              disabled={saving}
              className="px-4 py-2 rounded-md bg-primary text-on-primary text-xs font-semibold hover:bg-emerald/90 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {saving ? 'Saving...' : 'Save Provider'}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
