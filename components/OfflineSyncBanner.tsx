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
  getStorageEstimate,
  isItemNeedsAttention,
  isStorageLow,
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
import { watchOutboxLockRelease } from '@/lib/offline-lock';
import OfflineQueueRow from '@/components/OfflineQueueRow';

const OTHER_TAB_NOTE = 'Another tab or window is already syncing. Your items are safe; check again in a moment.';
const ALREADY_PROCESSED_NOTE = 'Already synced or removed in another tab.';

export default function OfflineSyncBanner({ userId }: { userId?: string }) {
  const [online, setOnline] = useState<boolean>(true);
  const [acts, setActs] = useState<PendingOfflineActivity[]>([]);
  const [reps, setReps] = useState<PendingOfflineReport[]>([]);
  const [muts, setMuts] = useState<PendingOfflineMutation[]>([]);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [lockedByOtherTab, setLockedByOtherTab] = useState<boolean>(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [confirmDiscardId, setConfirmDiscardId] = useState<string | null>(null);
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(() => getPersistentStorageState());
  const [storageLow, setStorageLow] = useState<boolean>(false);
  const didAutoSyncOnMountRef = useRef<boolean>(false);
  const totalQueuedRef = useRef<number>(0);
  const syncingRef = useRef<boolean>(false);
  const cancelLockWatchRef = useRef<(() => void) | null>(null);
  const noteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    void getStorageEstimate().then((est) => setStorageLow(isStorageLow(est)));
    const total = nextActs.length + nextReps.length + nextMuts.length;
    if (total === 0) {
      setDetailsOpen(false);
      setConfirmDiscardId(null);
      setConfirmOverwriteId(null);
    }
    return total;
  }, [userId]);

  const setTimedNote = useCallback((note: { kind: 'ok' | 'err' | 'info'; text: string } | null, clearAfterMs?: number) => {
    if (noteTimerRef.current) {
      clearTimeout(noteTimerRef.current);
      noteTimerRef.current = null;
    }
    setStatusNote(note);
    if (note && clearAfterMs) {
      noteTimerRef.current = setTimeout(() => {
        noteTimerRef.current = null;
        setStatusNote(null);
      }, clearAfterMs);
    }
  }, []);

  const clearLockWatch = useCallback(() => {
    cancelLockWatchRef.current?.();
    cancelLockWatchRef.current = null;
  }, []);

  const handleLockHeld = useCallback(() => {
    setLockedByOtherTab(true);
    setTimedNote({ kind: 'info', text: OTHER_TAB_NOTE });
    clearLockWatch();
    cancelLockWatchRef.current = watchOutboxLockRelease(() => {
      cancelLockWatchRef.current = null;
      setLockedByOtherTab(false);
      setStatusNote((prev) => (prev?.text === OTHER_TAB_NOTE ? null : prev));
      void refreshQueue();
    });
  }, [clearLockWatch, refreshQueue, setTimedNote]);

  const syncAll = useCallback(async (manual = false) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    setSyncing(true);
    setTimedNote(null);
    const sb = supabaseBrowser();
    const res = await flushAllOfflineWork(sb, userId, { manual });
    await refreshQueue();
    setSyncing(false);
    if (res.skippedDueToLock) {
      handleLockHeld();
      return;
    }
    clearLockWatch();
    setLockedByOtherTab(false);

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
      setTimedNote(
        {
          kind: 'ok',
          text: `Synced ${totalSynced} queued item${totalSynced === 1 ? '' : 's'}.`,
        },
        4000,
      );
    }
  }, [clearLockWatch, handleLockHeld, refreshQueue, setTimedNote, userId]);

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
      clearLockWatch();
      if (noteTimerRef.current) {
        clearTimeout(noteTimerRef.current);
        noteTimerRef.current = null;
      }
    };
  }, [clearLockWatch, refreshQueue, syncAll]);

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

  if (online && totalQueued === 0 && !statusNote && !storageLow) return null;

  const toneClass = !online
    ? 'sync-tone-warn'
    : failedCount > 0 || statusNote?.kind === 'err'
      ? 'sync-tone-danger'
      : storageLow
        ? 'sync-tone-warn'
        : totalQueued > 0 || statusNote?.kind === 'info'
          ? 'sync-tone-info'
          : 'sync-tone-ok';

  async function runItemRetry(
    queueId: string,
    work: () => Promise<{ ok: boolean; error: string | null; skippedDueToLock?: boolean; alreadyProcessed?: boolean }>,
    okText: string,
  ) {
    setBusyItemId(queueId);
    const res = await work();
    setConfirmOverwriteId(null);
    await refreshQueue();
    setBusyItemId(null);
    if (res.skippedDueToLock) {
      handleLockHeld();
    } else if (res.alreadyProcessed) {
      setTimedNote({ kind: 'info', text: ALREADY_PROCESSED_NOTE }, 3500);
    } else if (res.ok) {
      setTimedNote({ kind: 'ok', text: okText }, 3500);
    } else if (res.error) {
      setTimedNote({ kind: 'err', text: `Retry failed: ${res.error}` });
    }
  }

  const retryActivity = (item: PendingOfflineActivity, forceOverwrite = false) =>
    runItemRetry(
      item.queueId,
      async () => {
        const r = await retrySingleOfflineActivity(supabaseBrowser(), item, { forceOverwrite });
        return { ...r, ok: Boolean(r.row) };
      },
      forceOverwrite ? 'Overwrote server record with your queued activity.' : 'Synced queued activity.',
    );

  const retryReport = (item: PendingOfflineReport, forceOverwrite = false) =>
    runItemRetry(
      item.queueId,
      () => retrySingleOfflineReport(supabaseBrowser(), item, { forceOverwrite }),
      forceOverwrite ? 'Overwrote server report with your queued changes.' : 'Synced queued report.',
    );

  const retryMutation = (item: PendingOfflineMutation, forceOverwrite = false) =>
    runItemRetry(
      item.queueId,
      () => retrySingleOfflineMutation(supabaseBrowser(), item, { forceOverwrite }),
      forceOverwrite ? 'Overwrote server status with your queued update.' : 'Synced queued update.',
    );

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

  function rowProps(queueId: string) {
    return {
      online,
      busy: syncing || lockedByOtherTab || busyItemId === queueId,
      retrying: busyItemId === queueId,
      confirmingDiscard: confirmDiscardId === queueId,
      confirmingOverwrite: confirmOverwriteId === queueId,
      onAskDiscard: () => {
        setConfirmOverwriteId(null);
        setConfirmDiscardId(queueId);
      },
      onCancelDiscard: () => setConfirmDiscardId(null),
      onAskOverwrite: () => {
        setConfirmDiscardId(null);
        setConfirmOverwriteId(queueId);
      },
      onCancelOverwrite: () => setConfirmOverwriteId(null),
    };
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
                {mutCount > 0 ? ` · ${mutCount} field update${mutCount === 1 ? '' : 's'}` : ''}
                {lockedByOtherTab ? '.' : ' ready to sync.'}
              </>
            ) : (
              <strong>{statusNote?.text}</strong>
            )}
            {totalQueued > 0 && statusNote?.kind === 'info' ? ` ${statusNote.text}` : ''}
            {storageLow && (
              <span className="sync-persist-warn">
                {' '}Device storage is almost full. Sync queued work and free up space before logging more photos.
              </span>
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
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={syncing || lockedByOtherTab}
                title={lockedByOtherTab ? OTHER_TAB_NOTE : undefined}
                onClick={() => void syncAll(true)}
              >
                {syncing ? 'Syncing…' : lockedByOtherTab ? 'Syncing in another tab…' : `Sync Now (${totalQueued})`}
              </button>
            )}
          </div>
        </div>

        {detailsOpen && totalQueued > 0 && (
          <div className="sync-queue-list">
            {acts.map((item) => {
              const meta = describeQueuedActivity(item.payload, item.editingId);
              return (
                <OfflineQueueRow
                  key={item.queueId}
                  title={`Activity · ${meta.title}`}
                  subtitle={meta.subtitle}
                  lastError={item.lastError}
                  attempts={item.attempts}
                  onRetry={() => void retryActivity(item)}
                  onForceOverwrite={() => void retryActivity(item, true)}
                  onDiscard={() => void discardItem('activity', item.queueId)}
                  {...rowProps(item.queueId)}
                />
              );
            })}

            {reps.map((item) => {
              const meta = describeQueuedReport(item.payload, item.editingId);
              return (
                <OfflineQueueRow
                  key={item.queueId}
                  title={meta.title}
                  subtitle={meta.subtitle}
                  lastError={item.lastError}
                  attempts={item.attempts}
                  onRetry={() => void retryReport(item)}
                  onForceOverwrite={() => void retryReport(item, true)}
                  onDiscard={() => void discardItem('report', item.queueId)}
                  {...rowProps(item.queueId)}
                />
              );
            })}

            {muts.map((item) => {
              const meta = describeQueuedMutation(item.kind, item.payload);
              return (
                <OfflineQueueRow
                  key={item.queueId}
                  title={meta.title}
                  subtitle={meta.subtitle}
                  lastError={item.lastError}
                  attempts={item.attempts}
                  onRetry={() => void retryMutation(item)}
                  onForceOverwrite={() => void retryMutation(item, true)}
                  onDiscard={() => void discardItem('mutation', item.queueId)}
                  {...rowProps(item.queueId)}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
