import { AlertTriangle, X } from 'lucide-react';
import type { ProviderPublic } from '../types/quota';

interface ConfirmDeleteModalProps {
  provider: ProviderPublic | null;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDeleteModal({
  provider,
  deleting,
  onCancel,
  onConfirm,
}: ConfirmDeleteModalProps) {
  if (!provider) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-surface/80 backdrop-blur-[2px]"
        onClick={onCancel}
        aria-hidden="true"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-modal-title"
        className="relative z-10 w-full max-w-md bg-surface-card border border-border rounded-xl shadow-2xl overflow-hidden"
      >
        <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-rose shrink-0" aria-hidden="true" />
            <h2 id="delete-modal-title" className="text-base font-semibold text-on-surface">
              Delete Provider
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-surface-elevated border border-border text-on-surface-muted hover:text-on-surface hover:border-border-strong transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="px-5 py-4 flex flex-col gap-2">
          <p className="text-sm text-on-surface">
            Remove <span className="font-semibold">{provider.name}</span> (
            <code className="font-mono text-xs text-on-surface-muted">/proxy/{provider.slug}/v1</code>
            )?
          </p>
          <p className="text-xs text-on-surface-muted leading-relaxed">
            This permanently deletes its encrypted API key, quota snapshots, and associated request
            logs from the local SQLite database.
          </p>
        </div>

        <footer className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border bg-surface-card">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="px-4 py-2 rounded-md text-xs font-medium text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            className="px-4 py-2 rounded-md text-xs font-semibold bg-rose text-on-rose hover:bg-rose/90 disabled:opacity-60 transition-colors"
          >
            {deleting ? 'Deleting...' : 'Delete Provider'}
          </button>
        </footer>
      </section>
    </div>
  );
}
