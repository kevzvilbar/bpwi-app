import type { SupabaseClient } from '@supabase/supabase-js';
import type { DailyActivityRow } from './activity-types';
import { uploadBlobPhoto, uploadDataUrlPhoto } from './image-compress';
import { getErrorMessage } from './error-utils';
import {
  extractOfflineBlobId,
  HELD_FOR_ADMIN,
  shouldFlushItem,
  syncQueuedActivity,
  syncQueuedJobOrderStatus,
  syncQueuedPaviaDailyReading,
  syncQueuedPmTaskStatus,
  syncQueuedReport,
  syncQueuedShiftHandover,
  type PhotoUploader,
} from './offline-sync-core';
import { OUTBOX_LOCK, runLockedItemRetry, withOutboxFlushLock } from './offline-lock';
import {
  getOfflinePhotoBlob, MUTATION_STORE_NAME, notifyActivitySynced, notifyQueueChanged,
  putRecord, REPORT_STORE_NAME, STORE_NAME,
} from './offline-storage';
import {
  getOfflineMutations, getOfflineQueue, getOfflineReports,
  removeOfflineItem, removeOfflineMutation, removeOfflineReport,
  type OfflineSyncFailure, type PendingOfflineActivity, type PendingOfflineMutation, type PendingOfflineReport,
} from './offline-queue-store';

export * from './offline-queue-store';

export {
  describeSignOutOfflineWarning,
  formatQueueAgeLabel,
  getOldestQueuedAt,
  isItemNeedsAttention,
  isItemReadyForAutoRetry,
  MAX_OFFLINE_SYNC_ATTEMPTS,
} from './offline-sync-core';

export {
  buildActivityDraftKey,
  countActivityDrafts,
  deleteActivityDraft,
  deleteOfflinePhotoBlobs,
  FIELD_LAST_USER_KEY,
  getOfflinePhotoBlob,
  getPersistentStorageState,
  getStorageEstimate,
  isStorageLow,
  loadActivityDraft,
  loadFieldReferenceSnapshot,
  requestPersistentStorage,
  saveActivityDraft,
  saveFieldReferenceSnapshot,
  saveOfflinePhotoBlob,
  type ActivityFormDraft,
  type FieldReferenceSnapshot,
  type FieldSnapshotActType,
  type FieldSnapshotArea,
  type FieldSnapshotAssignment,
  type FieldSnapshotOperator,
  type FieldSnapshotShift,
  type FieldSnapshotStandby,
  type FieldSnapshotTask,
  type StoredPhotoBlobRecord,
} from './offline-storage';

const uploadQueuedPhoto: PhotoUploader = async (sb, orgId, raw, opts) => {
  const blobId = extractOfflineBlobId(raw);
  if (blobId) {
    const blob = await getOfflinePhotoBlob(blobId);
    if (!blob) {
      throw new Error('Queued photo file is missing from device storage. Remove or re-attach the photo to sync.');
    }
    return uploadBlobPhoto(sb, orgId, blob, opts);
  }
  return uploadDataUrlPhoto(sb, orgId, raw, opts);
};

async function recordActivityError(item: PendingOfflineActivity, message: string): Promise<void> {
  try {
    await putRecord(STORE_NAME, {
      ...item,
      attempts: (item.attempts ?? 0) + 1,
      lastError: message,
      lastAttemptAt: new Date().toISOString(),
    });
    notifyQueueChanged();
  } catch {
    /* ignore */
  }
}

/** Manual per-item retry. Shares the flush lock; see {@link runLockedItemRetry}. */
export function retrySingleOfflineActivity(
  sb: SupabaseClient,
  item: PendingOfflineActivity,
  opts?: { forceOverwrite?: boolean },
): Promise<{ row: DailyActivityRow | null; error: string | null; held?: boolean; skippedDueToLock?: boolean; alreadyProcessed?: boolean }> {
  return runLockedItemRetry<
    PendingOfflineActivity,
    { row: DailyActivityRow | null; error: string | null; held?: boolean; skippedDueToLock?: boolean; alreadyProcessed?: boolean }
  >(
    async () => (await getOfflineQueue(item.ownerUserId)).find((x) => x.queueId === item.queueId) ?? null,
    (latest) => syncActivityItem(sb, latest, opts),
    {
      busy: { row: null, error: null, skippedDueToLock: true },
      gone: { row: null, error: null, alreadyProcessed: true },
    },
  );
}

async function syncActivityItem(
  sb: SupabaseClient,
  item: PendingOfflineActivity,
  opts?: { forceOverwrite?: boolean },
): Promise<{ row: DailyActivityRow | null; error: string | null; held?: boolean }> {
  try {
    const row = (await syncQueuedActivity(
      sb,
      item.queueId,
      item.payload,
      uploadQueuedPhoto,
      item.editingId ?? null,
      opts?.forceOverwrite ? null : (item.expectedUpdatedAt ?? null),
    )) as DailyActivityRow;
    await removeOfflineItem(item.queueId);
    // Sent for approval: off this device, but not a saved log yet.
    if (HELD_FOR_ADMIN in row) return { row: null, error: null, held: true };
    notifyActivitySynced([row]);
    return { row, error: null };
  } catch (err: unknown) {
    const msg = getErrorMessage(err, 'Failed to sync activity');
    await recordActivityError(item, msg);
    return { row: null, error: msg };
  }
}

async function runActivityFlush(
  sb: SupabaseClient,
  ownerUserId?: string | null,
  opts?: { manual?: boolean },
): Promise<{ synced: DailyActivityRow[]; failed: number; errors: OfflineSyncFailure[] }> {
  const items = await getOfflineQueue(ownerUserId);
  const synced: DailyActivityRow[] = [];
  const errors: OfflineSyncFailure[] = [];
  const nowMs = Date.now();

  for (const item of items) {
    if (!shouldFlushItem(item, Boolean(opts?.manual), nowMs)) continue;
    const res = await syncActivityItem(sb, item);
    if (res.row) {
      synced.push(res.row);
    } else if (res.error) {
      errors.push({ queueId: item.queueId, message: res.error });
    }
  }

  return { synced, failed: errors.length, errors };
}

async function recordReportError(item: PendingOfflineReport, message: string): Promise<void> {
  try {
    await putRecord(REPORT_STORE_NAME, {
      ...item,
      attempts: (item.attempts ?? 0) + 1,
      lastError: message,
      lastAttemptAt: new Date().toISOString(),
    });
    notifyQueueChanged();
  } catch {
    /* ignore */
  }
}

/** Manual per-item retry. Shares the flush lock; see {@link runLockedItemRetry}. */
export function retrySingleOfflineReport(
  sb: SupabaseClient,
  item: PendingOfflineReport,
  opts?: { forceOverwrite?: boolean },
): Promise<{ ok: boolean; error: string | null; skippedDueToLock?: boolean; alreadyProcessed?: boolean }> {
  return runLockedItemRetry<
    PendingOfflineReport,
    { ok: boolean; error: string | null; skippedDueToLock?: boolean; alreadyProcessed?: boolean }
  >(
    async () => (await getOfflineReports(item.ownerUserId)).find((x) => x.queueId === item.queueId) ?? null,
    (latest) => syncReportItem(sb, latest, opts),
    {
      busy: { ok: false, error: null, skippedDueToLock: true },
      gone: { ok: false, error: null, alreadyProcessed: true },
    },
  );
}

async function syncReportItem(
  sb: SupabaseClient,
  item: PendingOfflineReport,
  opts?: { forceOverwrite?: boolean },
): Promise<{ ok: boolean; error: string | null }> {
  try {
    await syncQueuedReport(
      sb,
      item.editingId,
      item.payload,
      opts?.forceOverwrite ? null : (item.expectedUpdatedAt ?? null),
    );
    await removeOfflineReport(item.queueId);
    return { ok: true, error: null };
  } catch (err: unknown) {
    const msg = getErrorMessage(err, 'Failed to sync report');
    await recordReportError(item, msg);
    return { ok: false, error: msg };
  }
}

async function runReportFlush(
  sb: SupabaseClient,
  ownerUserId?: string | null,
  opts?: { manual?: boolean },
): Promise<{ synced: number; failed: number; errors: OfflineSyncFailure[] }> {
  const items = await getOfflineReports(ownerUserId);
  let synced = 0;
  const errors: OfflineSyncFailure[] = [];
  const nowMs = Date.now();

  for (const item of items) {
    if (!shouldFlushItem(item, Boolean(opts?.manual), nowMs)) continue;
    const res = await syncReportItem(sb, item);
    if (res.ok) {
      synced += 1;
    } else if (res.error) {
      errors.push({ queueId: item.queueId, message: res.error });
    }
  }

  return { synced, failed: errors.length, errors };
}

async function recordMutationError(item: PendingOfflineMutation, message: string): Promise<void> {
  try {
    await putRecord(MUTATION_STORE_NAME, {
      ...item,
      attempts: (item.attempts ?? 0) + 1,
      lastError: message,
      lastAttemptAt: new Date().toISOString(),
    });
    notifyQueueChanged();
  } catch {
    /* ignore */
  }
}

export function notifyPaviaReadingSynced(row: Record<string, unknown>): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('bpwi-pavia-reading-synced', { detail: { row } }));
  } catch {
    /* ignore */
  }
}

/** Manual per-item retry. Shares the flush lock; see {@link runLockedItemRetry}. */
export function retrySingleOfflineMutation(
  sb: SupabaseClient,
  item: PendingOfflineMutation,
  opts?: { forceOverwrite?: boolean },
): Promise<{ ok: boolean; error: string | null; skippedDueToLock?: boolean; alreadyProcessed?: boolean }> {
  return runLockedItemRetry<
    PendingOfflineMutation,
    { ok: boolean; error: string | null; skippedDueToLock?: boolean; alreadyProcessed?: boolean }
  >(
    async () => (await getOfflineMutations(item.ownerUserId)).find((x) => x.queueId === item.queueId) ?? null,
    (latest) => syncMutationItem(sb, latest, opts),
    {
      busy: { ok: false, error: null, skippedDueToLock: true },
      gone: { ok: false, error: null, alreadyProcessed: true },
    },
  );
}

async function syncMutationItem(
  sb: SupabaseClient,
  item: PendingOfflineMutation,
  opts?: { forceOverwrite?: boolean },
): Promise<{ ok: boolean; error: string | null }> {
  try {
    if (item.kind === 'pavia_daily_reading') {
      const syncedRow = await syncQueuedPaviaDailyReading(sb, item.queueId, item.payload, uploadQueuedPhoto);
      notifyPaviaReadingSynced(syncedRow);
    } else if (item.kind === 'pm_task_status') {
      await syncQueuedPmTaskStatus(
        sb,
        item.targetId,
        item.payload,
        opts?.forceOverwrite ? null : (item.expectedStatus ?? null),
      );
    } else if (item.kind === 'shift_handover') {
      await syncQueuedShiftHandover(sb, item.payload);
    } else {
      await syncQueuedJobOrderStatus(
        sb,
        item.targetId,
        item.payload,
        opts?.forceOverwrite ? null : (item.expectedUpdatedAt ?? null),
      );
    }
    await removeOfflineMutation(item.queueId);
    return { ok: true, error: null };
  } catch (err: unknown) {
    const msg = getErrorMessage(err, 'Failed to sync offline change');
    await recordMutationError(item, msg);
    return { ok: false, error: msg };
  }
}

async function runMutationFlush(
  sb: SupabaseClient,
  ownerUserId?: string | null,
  opts?: { manual?: boolean },
): Promise<{ synced: number; failed: number; errors: OfflineSyncFailure[] }> {
  const items = await getOfflineMutations(ownerUserId);
  let synced = 0;
  const errors: OfflineSyncFailure[] = [];
  const nowMs = Date.now();

  for (const item of items) {
    if (!shouldFlushItem(item, Boolean(opts?.manual), nowMs)) continue;
    const res = await syncMutationItem(sb, item);
    if (res.ok) {
      synced += 1;
    } else if (res.error) {
      errors.push({ queueId: item.queueId, message: res.error });
    }
  }

  return { synced, failed: errors.length, errors };
}

export interface FlushAllOfflineResult {
  activities: { synced: DailyActivityRow[]; failed: number; errors: OfflineSyncFailure[] };
  reports: { synced: number; failed: number; errors: OfflineSyncFailure[] };
  mutations: { synced: number; failed: number; errors: OfflineSyncFailure[] };
  skippedDueToLock: boolean;
}

/**
 * Flushes all queued activities, reports, and mutations sequentially under a single cross-tab
 * Web Lock (`bpwi-outbox-flush`) so multiple open tabs or PWA windows cannot double-upload photos
 * or race retry counters.
 */
export async function flushAllOfflineWork(
  sb: SupabaseClient,
  ownerUserId?: string | null,
  opts?: { manual?: boolean },
): Promise<FlushAllOfflineResult> {
  const empty: FlushAllOfflineResult = {
    activities: { synced: [], failed: 0, errors: [] },
    reports: { synced: 0, failed: 0, errors: [] },
    mutations: { synced: 0, failed: 0, errors: [] },
    skippedDueToLock: true,
  };
  return withOutboxFlushLock(
    OUTBOX_LOCK,
    async () => {
      const activities = await runActivityFlush(sb, ownerUserId, opts);
      const reports = await runReportFlush(sb, ownerUserId, opts);
      const mutations = await runMutationFlush(sb, ownerUserId, opts);
      return { activities, reports, mutations, skippedDueToLock: false };
    },
    empty,
  );
}
