import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import {
  createProvider,
  deleteProvider,
  fetchLogs,
  fetchOverview,
  pollAllProviders,
  pollProvider,
  testProviderConnection,
  toggleProvider,
  updateProvider,
} from './lib/api';
import type {
  LogsResponse,
  OverviewProviderCard,
  OverviewResponse,
  ProviderFormPayload,
  ProviderPublic,
} from './types/quota';
import { Sidebar, type NavTab } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { ProvidersView } from './components/ProvidersView';
import { LogsView } from './components/LogsView';
import { ProviderModal } from './components/ProviderModal';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';

function getInitialTab(): NavTab {
  if (typeof window === 'undefined') return 'overview';
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (hash === 'providers' || hash === 'logs') return hash;
  return 'overview';
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>(getInitialTab);
  const [range, setRange] = useState<'24h' | '7d'>('24h');

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);

  const [logs, setLogs] = useState<LogsResponse | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logPage, setLogPage] = useState(1);
  const [logProviderFilter, setLogProviderFilter] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<ProviderPublic | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProviderPublic | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [testingId, setTestingId] = useState<number | null>(null);
  const [pollingId, setPollingId] = useState<number | null>(null);
  const [pollingAll, setPollingAll] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [feedbackById, setFeedbackById] = useState<
    Record<number, { ok: boolean; message: string }>
  >({});

  const [toast, setToast] = useState<{ ok: boolean; message: string } | null>(null);

  const showToast = useCallback((ok: boolean, message: string) => {
    setToast({ ok, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3500);
  }, []);

  const loadOverview = useCallback(
    async (targetRange: '24h' | '7d' = range) => {
      setOverviewLoading(true);
      try {
        const res = await fetchOverview(targetRange);
        setOverview(res);
      } catch (err) {
        showToast(false, err instanceof Error ? err.message : 'Failed to load dashboard data');
      } finally {
        setOverviewLoading(false);
      }
    },
    [range, showToast],
  );

  const loadLogs = useCallback(
    async (page = logPage, providerId = logProviderFilter, status = logStatusFilter) => {
      setLogsLoading(true);
      try {
        const res = await fetchLogs({ page, limit: 50, providerId, status });
        setLogs(res);
      } catch (err) {
        showToast(false, err instanceof Error ? err.message : 'Failed to load request logs');
      } finally {
        setLogsLoading(false);
      }
    },
    [logPage, logProviderFilter, logStatusFilter, showToast],
  );

  // Initial load & range change
  useEffect(() => {
    void loadOverview(range);
  }, [range, loadOverview]);

  // Load logs when viewing logs tab or changing filters/page
  useEffect(() => {
    if (activeTab === 'logs') {
      void loadLogs(logPage, logProviderFilter, logStatusFilter);
    }
  }, [activeTab, logPage, logProviderFilter, logStatusFilter, loadLogs]);

  // Tick cooldown countdown smoothly when any provider is cooling down
  useEffect(() => {
    const hasCooldown = overview?.providers.some((p) => p.cooldown_remaining_sec > 0);
    if (!hasCooldown) return;

    const timer = window.setInterval(() => {
      setOverview((prev) => {
        if (!prev) return prev;
        let expiredAny = false;
        const nextProviders = prev.providers.map((p) => {
          if (p.cooldown_remaining_sec <= 0) return p;
          const nextSec = p.cooldown_remaining_sec - 1;
          if (nextSec <= 0) expiredAny = true;
          return {
            ...p,
            cooldown_remaining_sec: Math.max(0, nextSec),
            status:
              nextSec <= 0 && p.has_api_key && p.is_enabled ? 'online' : p.status,
          };
        });
        if (expiredAny) {
          void loadOverview(range);
        }
        return { ...prev, providers: nextProviders };
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [overview?.providers, loadOverview, range]);

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    window.history.replaceState(null, '', `#${tab}`);
  };

  const handleOpenAddModal = () => {
    setEditingProvider(null);
    setModalOpen(true);
  };

  const handleOpenEditModal = (provider: ProviderPublic) => {
    setEditingProvider(provider);
    setModalOpen(true);
  };

  const handleSaveProvider = async (payload: ProviderFormPayload, editingId: number | null) => {
    if (editingId !== null) {
      await updateProvider(editingId, payload);
      showToast(true, `Updated ${payload.name}`);
    } else {
      await createProvider(payload);
      showToast(true, `Added ${payload.name} (/proxy/${payload.slug}/v1)`);
    }
    await loadOverview(range);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteProvider(deleteTarget.id);
      showToast(true, `Deleted ${deleteTarget.name}`);
      setDeleteTarget(null);
      await loadOverview(range);
    } catch (err) {
      showToast(false, err instanceof Error ? err.message : 'Failed to delete provider');
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleProvider = async (provider: ProviderPublic, nextEnabled: boolean) => {
    setTogglingId(provider.id);
    try {
      await toggleProvider(provider.id, nextEnabled);
      await loadOverview(range);
    } catch (err) {
      showToast(false, err instanceof Error ? err.message : 'Failed to toggle provider');
    } finally {
      setTogglingId(null);
    }
  };

  const handleTestProvider = async (provider: ProviderPublic | OverviewProviderCard) => {
    setTestingId(provider.id);
    try {
      const result = await testProviderConnection(provider.id);
      setFeedbackById((prev) => ({
        ...prev,
        [provider.id]: { ok: result.ok, message: result.message },
      }));
      showToast(result.ok, `${provider.name}: ${result.message}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection test failed';
      setFeedbackById((prev) => ({
        ...prev,
        [provider.id]: { ok: false, message: msg },
      }));
      showToast(false, `${provider.name}: ${msg}`);
    } finally {
      setTestingId(null);
    }
  };

  const handlePollProvider = async (provider: ProviderPublic) => {
    setPollingId(provider.id);
    try {
      const result = await pollProvider(provider.id);
      setFeedbackById((prev) => ({
        ...prev,
        [provider.id]: { ok: result.ok, message: result.message },
      }));
      showToast(result.ok, `${provider.name}: ${result.message}`);
      await loadOverview(range);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Poll failed';
      setFeedbackById((prev) => ({
        ...prev,
        [provider.id]: { ok: false, message: msg },
      }));
      showToast(false, `${provider.name}: ${msg}`);
    } finally {
      setPollingId(null);
    }
  };

  const handlePollAll = async () => {
    setPollingAll(true);
    try {
      const result = await pollAllProviders();
      showToast(
        result.succeeded > 0 || result.polled_count === 0,
        `Polled ${result.polled_count} endpoint(s) · ${result.succeeded} succeeded`,
      );
      await loadOverview(range);
    } catch (err) {
      showToast(false, err instanceof Error ? err.message : 'Poll all failed');
    } finally {
      setPollingAll(false);
    }
  };

  const providers = overview?.providers ?? [];

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-on-surface">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        providerCount={providers.length}
        activeFailoverCount={overview?.kpis.active_providers ?? 0}
      />

      <main className="flex-1 min-w-0 p-4 sm:p-6 pb-24 lg:pb-8 max-w-[1440px]">
        {activeTab === 'overview' && (
          <OverviewView
            data={overview}
            loading={overviewLoading}
            range={range}
            onChangeRange={setRange}
            onRefresh={() => void loadOverview(range)}
            onOpenAddModal={handleOpenAddModal}
            onOpenEditModal={handleOpenEditModal}
            onQuickTest={(p) => void handleTestProvider(p)}
            testingId={testingId}
          />
        )}

        {activeTab === 'providers' && (
          <ProvidersView
            providers={providers}
            loading={overviewLoading}
            feedbackById={feedbackById}
            testingId={testingId}
            pollingId={pollingId}
            pollingAll={pollingAll}
            togglingId={togglingId}
            onAddProvider={handleOpenAddModal}
            onEditProvider={handleOpenEditModal}
            onDeleteRequest={setDeleteTarget}
            onToggleProvider={(p, next) => void handleToggleProvider(p, next)}
            onTestProvider={(p) => void handleTestProvider(p)}
            onPollProvider={(p) => void handlePollProvider(p)}
            onPollAll={() => void handlePollAll()}
          />
        )}

        {activeTab === 'logs' && (
          <LogsView
            logs={logs}
            providers={providers}
            loading={logsLoading}
            providerIdFilter={logProviderFilter}
            statusFilter={logStatusFilter}
            onChangeProviderFilter={(val) => {
              setLogProviderFilter(val);
              setLogPage(1);
            }}
            onChangeStatusFilter={(val) => {
              setLogStatusFilter(val);
              setLogPage(1);
            }}
            onChangePage={setLogPage}
            onRefresh={() => void loadLogs(logPage, logProviderFilter, logStatusFilter)}
          />
        )}
      </main>

      {/* Modals */}
      <ProviderModal
        open={modalOpen}
        editingProvider={editingProvider}
        onClose={() => setModalOpen(false)}
        onSave={handleSaveProvider}
      />

      <ConfirmDeleteModal
        provider={deleteTarget}
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-50 max-w-sm flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border shadow-xl text-xs ${
            toast.ok
              ? 'bg-emerald-subtle border-emerald/40 text-on-emerald-subtle'
              : 'bg-amber-subtle border-amber/40 text-on-amber-subtle'
          }`}
        >
          {toast.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 truncate">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="ml-1 opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
