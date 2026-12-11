'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { reportClientTelemetry } from '@/lib/client-telemetry';
import { classifySyncError } from '@/lib/error-utils';
import {
  flushAllOfflineWork,
  formatQueueAgeLabel,
  getOfflineMutations,
  getOfflineQueue,
  getOfflineReports,
  getOldestQueuedAt,
  getPersistentStorageState,
  isItemNeedsAttention,
  MAX_OFFLINE_SYNC_ATTEMPTS,
  removeOfflineItem,
  removeOfflineMutation,
  removeOfflineReport,
  requestPersistentStorage,
  retrySingleOfflineActivity,
  retrySingleOfflineMutation,
  retrySingleOfflineReport,
  type PendingOfflineActivity,
  type PendingOfflineMutation,
  type PendingOfflineReport,
} from '@/lib/offline-queue';
import {
  describeQueuedActivity,
  describeQueuedMutation,
  describeQueuedReport,
  isSyncConflictError,
} from '@/lib/offline-sync-core';
import { Badge } from '@/components/ui';

export default function OfflineSyncBanner({ userId }: { userId?: string }) {
  const [online, setOnline] = useState<boolean>(true);
  const [acts, setActs] = useState<PendingOfflineActivity[]>([]);
  const [reps, setReps] = useState<PendingOfflineReport[]>([]);
  const [muts, setMuts] = useState<PendingOfflineMutation[]>([]);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(() => getPersistentStorageState());
  const didAutoSyncOnMountRef = useRef<boolean>(false);
  const totalQueuedRef = useRef<number>(0);
  const syncingRef = useRef<boolean>(false);

  const refreshQueue = useCallback(async () => {
    const [nextActs, nextReps, nextMuts] = await Promise.all([
      getOfflineQueue(userId),
      getOfflineReports(userId),
      getOfflineMutations(userId),
    ]);
    setActs(nextActs);
    setReps(nextReps);
    setMuts(nextMuts);
    setStoragePersisted(getPersistentStorageState());
    const total = nextActs.length + nextReps.length + nextMuts.length;
    if (total === 0) {
      setDetailsOpen(false);
      setConfirmDiscardId(null);
      setConfirmOverwriteId(null);
    }
    return total;
  }, [userId]);

  const syncAll = useCallback(async (manual = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    setSyncing(true);
    setStatusNote(null);
    const sb = supabaseBrowser();
    const res = await flushAllOfflineWork(sb, userId, { manual });
    await refreshQueue();
    setSyncing(false);
    if (res.skippedDueToLock) return;

    const actRes = res.activities;
    const repRes = res.reports;
    const mutRes = res.mutations;
    const totalSynced = actRes.synced.length + repRes.synced + mutRes.synced;
    const totalFailed = actRes.failed + repRes.failed + mutRes.failed;
    if (totalFailed > 0) {
      const firstErr =
        actRes.errors[0]?.message ?? repRes.errors[0]?.message ?? mutRes.errors[0]?.message ?? 'Sync failed';
      const errKind = classifySyncError(firstErr);
      reportClientTelemetry({
        event: 'offline_sync_failed',
        category: errKind,
        failedCount: totalFailed,
        syncedCount: totalSynced,
        route: typeof window !== 'undefined' ? window.location.pathname : undefined,
        message: firstErr,
      });
      if (errKind === 'auth') {
        setStatusNote({
          kind: 'err',
          text: `Session expired — sign in again to sync ${totalFailed} queued item${totalFailed === 1 ? '' : 's'}. Your unsent work is safe on this device.`,
        });
        setDetailsOpen(true);
      } else if (errKind === 'conflict') {
        setStatusNote({
          kind: 'err',
          text:
            totalSynced > 0
              ? `Synced ${totalSynced} item(s), but ${totalFailed} conflict(s) occurred — record was updated elsewhere while offline. Inspect queue to keep your edit or discard.`
              : `${totalFailed} sync conflict${totalFailed === 1 ? '' : 's'} — record was updated elsewhere while offline. Inspect queue to keep your edit or discard.`,
        });
        setDetailsOpen(true);
      } else if (errKind === 'network') {
        setStatusNote({
          kind: 'err',
          text:
            totalSynced > 0
              ? `Synced ${totalSynced} item(s); connection is weak so ${totalFailed} remaining item(s) will retry automatically.`
              : `Connection is weak — ${totalFailed} queued item${totalFailed === 1 ? '' : 's'} will retry automatically.`,
        });
      } else {
        setStatusNote({
          kind: 'err',
          text:
            totalSynced > 0
              ? `Synced ${totalSynced} item(s), but ${totalFailed} failed: ${firstErr}`
              : `${totalFailed} queued item${totalFailed === 1 ? '' : 's'} failed to sync: ${firstErr}`,
        });
        setDetailsOpen(true);
      }
    } else if (totalSynced > 0) {
      setStatusNote({
        kind: 'ok',
        text: `Synced ${totalSynced} queued item${totalSynced === 1 ? '' : 's'}.`,
      });
      setTimeout(() => setStatusNote(null), 4000);
    }
  }, [refreshQueue, userId]);

  useEffect(() => {
    totalQueuedRef.current = acts.length + reps.length + muts.length;
  }, [acts.length, reps.length, muts.length]);

  useEffect(() => {
    syncingRef.current = syncing;
  }, [syncing]);

  useEffect(() => {
    const isNowOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    setOnline(isNowOnline);
    void requestPersistentStorage().then((granted) => {
      if (granted !== null) setStoragePersisted(granted);
    });
    void refreshQueue().then((total) => {
      if (isNowOnline && total > 0 && !didAutoSyncOnMountRef.current) {
        didAutoSyncOnMountRef.current = true;
        void syncAll(false);
      }
    });

    const onOnline = () => {
      setOnline(true);
      void syncAll(false);
    };
    const onOffline = () => setOnline(false);
    const onQueueChanged = () => void refreshQueue();
    const tryForegroundSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (totalQueuedRef.current > 0 && !syncingRef.current) {
        void syncAll(false);
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('bpwi-offline-queue-changed', onQueueChanged);
    window.addEventListener('focus', tryForegroundSync);
    document.addEventListener('visibilitychange', tryForegroundSync);
    const retryInterval = setInterval(tryForegroundSync, 120_000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('bpwi-offline-queue-changed', onQueueChanged);
      window.removeEventListener('focus', tryForegroundSync);
      document.removeEventListener('visibilitychange', tryForegroundSync);
      clearInterval(retryInterval);
    };
  }, [refreshQueue, syncAll]);

  const actCount = acts.length;
  const repCount = reps.length;
  const mutCount = muts.length;
  const totalQueued = actCount + repCount + mutCount;
  const allItems = [...acts, ...reps, ...muts];
  const oldestQueuedAt = getOldestQueuedAt(allItems);
  const oldestAgeLabel = formatQueueAgeLabel(oldestQueuedAt);
  const failedCount = allItems.filter((item) => Boolean(item.lastError)).length;
  const needsAttentionCount = allItems.filter((item) => isItemNeedsAttention(item)).length;
  const conflictCount = allItems.filter((item) => isSyncConflictError(item.lastError)).length;
  const showPersistenceWarning = storagePersisted === false && (totalQueued > 0 || !online);

  if (online && totalQueued === 0 && !statusNote) return null;

  const toneClass = !online
    ? 'sync-tone-warn'
    : failedCount > 0 || statusNote?.kind === 'err'
      ? 'sync-tone-danger'
      : totalQueued > 0
        ? 'sync-tone-info'
        : 'sync-tone-ok';

  async function retryActivity(item: PendingOfflineActivity, forceOverwrite = false) {
    setBusyItemId(item.queueId);
    const res = await retrySingleOfflineActivity(supabaseBrowser(), item, { forceOverwrite });
    setConfirmOverwriteId(null);
    await refreshQueue();
    setBusyItemId(null);
    if (res.row) {
      setStatusNote({
        kind: 'ok',
        text: forceOverwrite ? 'Overwrote server record with your queued activity.' : 'Synced queued activity.',
      });
      setTimeout(() => setStatusNote(null), 3500);
    } else if (res.error) {
      setStatusNote({ kind: 'err', text: `Retry failed: ${res.error}` });
    }
  }

  async function retryReport(item: PendingOfflineReport, forceOverwrite = false) {
    setBusyItemId(item.queueId);
    const res = await retrySingleOfflineReport(supabaseBrowser(), item, { forceOverwrite });
    setConfirmOverwriteId(null);
    await refreshQueue();
    setBusyItemId(null);
    if (res.ok) {
      setStatusNote({
        kind: 'ok',
        text: forceOverwrite ? 'Overwrote server report with your queued changes.' : 'Synced queued report.',
      });
      setTimeout(() => setStatusNote(null), 3500);
    } else if (res.error) {
      setStatusNote({ kind: 'err', text: `Retry failed: ${res.error}` });
    }
  }

  async function retryMutation(item: PendingOfflineMutation, forceOverwrite = false) {
    setBusyItemId(item.queueId);
    const res = await retrySingleOfflineMutation(supabaseBrowser(), item, { forceOverwrite });
    setConfirmOverwriteId(null);
    await refreshQueue();
    setBusyItemId(null);
    if (res.ok) {
      setStatusNote({
        kind: 'ok',
        text: forceOverwrite ? 'Overwrote server status with your queued update.' : 'Synced queued update.',
      });
      setTimeout(() => setStatusNote(null), 3500);
    } else if (res.error) {
      setStatusNote({ kind: 'err', text: `Retry failed: ${res.error}` });
    }
  }

  async function discardItem(kind: 'activity' | 'report' | 'mutation', queueId: string) {
    setBusyItemId(queueId);
    if (kind === 'activity') await removeOfflineItem(queueId);
    else if (kind === 'report') await removeOfflineReport(queueId);
    else await removeOfflineMutation(queueId);
    setConfirmDiscardId(null);
    setConfirmOverwriteId(null);
    await refreshQueue();
    setBusyItemId(null);
  }

  function renderQueueRow(
    key: string,
    queueId: string,
    title: string,
    subtitle: string,
    lastError: string | null | undefined,
    attempts: number | undefined,
    onRetry: () => void,
    onForceOverwrite: () => void,
    onDiscard: () => void,
  ) {
    const busy = syncing || busyItemId === queueId;
    const isConflict = isSyncConflictError(lastError);
    const cappedOut = (attempts ?? 0) >= MAX_OFFLINE_SYNC_ATTEMPTS;
    return (
      <div
        key={key}
        className={`sync-queue-item${isConflict ? ' has-conflict' : lastError ? ' has-error' : ''}`}
      >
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
            confirmOverwriteId === queueId ? (
              <>
                <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={onForceOverwrite}>
                  Confirm Overwrite
                </button>
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setConfirmOverwriteId(null)}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => {
                    setConfirmDiscardId(null);
                    setConfirmOverwriteId(queueId);
                  }}
                >
                  Overwrite Server
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => {
                    if (typeof window !== 'undefined') window.location.reload();
                  }}
                >
                  Refresh Page
                </button>
              </>
            )
          ) : (
            online && (
              <button type="button" className="btn btn-sm" disabled={busy} onClick={onRetry}>
                {busyItemId === queueId ? 'Retrying…' : 'Retry'}
              </button>
            )
          )}
          {confirmDiscardId === queueId ? (
            <>
              <button type="button" className="btn btn-sm btn-danger-soft" disabled={busy} onClick={onDiscard}>
                Confirm discard
              </button>
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setConfirmDiscardId(null)}>
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-danger-soft"
              disabled={busy}
              onClick={() => {
                setConfirmOverwriteId(null);
                setConfirmDiscardId(queueId);
              }}
            >
              Discard
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`no-print sync-banner ${toneClass}`}
      role={failedCount > 0 || statusNote?.kind === 'err' ? 'alert' : 'status'}
    >
      <div className="sync-banner-inner">
        <div className="sync-banner-bar">
          <span>
            {!online ? (
              <>
                <strong>Offline Mode:</strong> No internet signal. Field logs, reports, PM updates &amp; handovers will queue on this device
                {totalQueued > 0
                  ? ` (${totalQueued} waiting${oldestAgeLabel ? ` · oldest ${oldestAgeLabel}` : ''})`
                  : ''}.
              </>
            ) : failedCount > 0 ? (
              <>
                <strong>
                  {failedCount} queued item{failedCount === 1 ? '' : 's'} need attention
                  {conflictCount > 0 ? ` (${conflictCount} conflict${conflictCount === 1 ? '' : 's'})` : ''}
                  {needsAttentionCount > conflictCount ? ` (${needsAttentionCount - conflictCount} paused)` : ''}
                </strong>
                {totalQueued > failedCount ? ` (${totalQueued} total queued)` : ''}
                {oldestAgeLabel ? ` · oldest ${oldestAgeLabel}` : ''}.
                {statusNote?.kind === 'err' ? ` ${statusNote.text}` : ' Inspect details to retry or discard.'}
              </>
            ) : totalQueued > 0 ? (
              <>
                <strong>{totalQueued} queued offline</strong>
                {oldestAgeLabel ? ` · oldest ${oldestAgeLabel}` : ''}
                {actCount > 0 ? ` · ${actCount} activit${actCount === 1 ? 'y' : 'ies'}` : ''}
                {repCount > 0 ? ` · ${repCount} report${repCount === 1 ? '' : 's'}` : ''}
                {mutCount > 0 ? ` · ${mutCount} field update${mutCount === 1 ? '' : 's'}` : ''} ready to sync.
              </>
            ) : (
              <strong>{statusNote?.text}</strong>
            )}
            {showPersistenceWarning && (
              <span className="sync-persist-warn">
                {' '}Device storage is not persistent — sync before clearing browser data or running low on disk space.
              </span>
            )}
          </span>

          <div className="row-wrap">
            {totalQueued > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen((o) => !o)}
              >
                {detailsOpen ? 'Hide Queue' : `Inspect Queue (${totalQueued})`}
              </button>
            )}
            {online && totalQueued > 0 && (
              <button type="button" className="btn btn-primary btn-sm" disabled={syncing} onClick={() => void syncAll(true)}>
                {syncing ? 'Syncing…' : `Sync Now (${totalQueued})`}
              </button>
            )}
          </div>
        </div>

        {detailsOpen && totalQueued > 0 && (
          <div className="sync-queue-list">
            {acts.map((item) => {
              const meta = describeQueuedActivity(item.payload, item.editingId);
              return renderQueueRow(
                item.queueId,
                item.queueId,
                `Activity · ${meta.title}`,
                meta.subtitle,
                item.lastError,
                item.attempts,
                () => void retryActivity(item),
                () => void retryActivity(item, true),
                () => void discardItem('activity', item.queueId),
              );
            })}

            {reps.map((item) => {
              const meta = describeQueuedReport(item.payload, item.editingId);
              return renderQueueRow(
                item.queueId,
                item.queueId,
                meta.title,
                meta.subtitle,
                item.lastError,
                item.attempts,
                () => void retryReport(item),
                () => void retryReport(item, true),
                () => void discardItem('report', item.queueId),
              );
            })}

            {muts.map((item) => {
              const meta = describeQueuedMutation(item.kind, item.payload);
              return renderQueueRow(
                item.queueId,
                item.queueId,
                meta.title,
                meta.subtitle,
                item.lastError,
                item.attempts,
                () => void retryMutation(item),
                () => void retryMutation(item, true),
                () => void discardItem('mutation', item.queueId),
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
