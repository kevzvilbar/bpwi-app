'use client';

import { MAX_OFFLINE_SYNC_ATTEMPTS } from '@/lib/offline-queue';
import { isSyncConflictError } from '@/lib/offline-sync-core';
import { Badge } from '@/components/ui';

type Props = {
  title: string;
  subtitle: string;
  lastError: string | null | undefined;
  attempts: number | undefined;
  online: boolean;
  busy: boolean;
  retrying: boolean;
  confirmingDiscard: boolean;
  confirmingOverwrite: boolean;
  onRetry: () => void;
  onForceOverwrite: () => void;
  onDiscard: () => void;
  onAskDiscard: () => void;
  onCancelDiscard: () => void;
  onAskOverwrite: () => void;
  onCancelOverwrite: () => void;
};

/** One queued item in the offline sync banner's inspect list. */
export default function OfflineQueueRow({
  title, subtitle, lastError, attempts, online, busy, retrying, confirmingDiscard, confirmingOverwrite,
  onRetry, onForceOverwrite, onDiscard, onAskDiscard, onCancelDiscard, onAskOverwrite, onCancelOverwrite,
}: Props) {
  const isConflict = isSyncConflictError(lastError);
  const cappedOut = (attempts ?? 0) >= MAX_OFFLINE_SYNC_ATTEMPTS;
  return (
    <div className={`sync-queue-item${isConflict ? ' has-conflict' : lastError ? ' has-error' : ''}`}>
      <div className="sync-queue-meta">
        <div className="row-wrap gap-xs">
          <span className="text-sm font-bold">{title}</span>
          {isConflict && <Badge tone="warn" size="sm">Conflict</Badge>}
          {cappedOut && !isConflict && <Badge tone="danger" size="sm">Needs attention</Badge>}
        </div>
        <div className="text-secondary-xs">{subtitle}</div>
        {lastError && (
          <div className="field-error">
            Sync error{attempts ? ` (attempt ${attempts})` : ''}: {lastError}
            {cappedOut ? ' — Auto-retry paused; tap Retry when ready.' : ''}
          </div>
        )}
      </div>

      <div className="row-wrap">
        {online && isConflict ? (
          confirmingOverwrite ? (
            <>
              <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={onForceOverwrite}>
                Confirm Overwrite
              </button>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={onCancelOverwrite}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={onAskOverwrite}>
                Overwrite Server
              </button>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => window.location.reload()}>
                Refresh Page
              </button>
            </>
          )
        ) : (
          online && (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={onRetry}>
              {retrying ? 'Retrying…' : 'Retry'}
            </button>
          )
        )}
        {confirmingDiscard ? (
          <>
            <button type="button" className="btn btn-sm btn-danger-soft" disabled={busy} onClick={onDiscard}>
              Confirm discard
            </button>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={onCancelDiscard}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-sm btn-danger-soft" disabled={busy} onClick={onAskDiscard}>
            Discard
          </button>
        )}
      </div>
    </div>
  );
}
