import { newClientId } from './offline-sync-core';
import {
  findCoalescableActivityIndex, findCoalescableMutationIndex, findCoalescableReportIndex,
  isOwnedByUser, type OfflineMutationKind,
} from './offline-queue-policy';
import {
  countActivityDrafts,
  deleteOfflinePhotoBlobs,
  DRAFT_STORE_NAME,
  extractBlobIdsFromPhotoUrls,
  FIELD_LAST_USER_KEY,
  MUTATION_STORE_NAME,
  notifyQueueChanged,
  openSyncDb,
  PHOTO_BLOB_STORE,
  putRecord,
  REF_SNAPSHOT_STORE,
  REPORT_STORE_NAME,
  requestPersistentStorage,
  STORE_NAME,
  type ActivityFormDraft,
  type FieldReferenceSnapshot,
  type StoredPhotoBlobRecord,
} from './offline-storage';

export type EnqueueOfflineOptions = {
  editingId?: string | null;
  expectedUpdatedAt?: string | null;
};

export type PendingOfflineActivity = {
  queueId: string;
  queuedAt: string;
  ownerUserId?: string | null;
  attempts?: number;
  lastError?: string | null;
  lastAttemptAt?: string | null;
  editingId?: string | null;
  expectedUpdatedAt?: string | null;
  payload: Record<string, unknown>;
};

export type PendingOfflineReport = {
  queueId: string;
  queuedAt: string;
  ownerUserId?: string | null;
  attempts?: number;
  lastError?: string | null;
  lastAttemptAt?: string | null;
  editingId: string | null;
  expectedUpdatedAt?: string | null;
  payload: Record<string, unknown>;
};

export type OfflineSyncFailure = {
  queueId: string;
  message: string;
};

export type PendingOfflineMutation = {
  queueId: string;
  kind: OfflineMutationKind;
  targetId: string;
  queuedAt: string;
  ownerUserId?: string | null;
  attempts?: number;
  lastError?: string | null;
  lastAttemptAt?: string | null;
  expectedUpdatedAt?: string | null;
  expectedStatus?: string | null;
  payload: Record<string, unknown>;
};

export async function enqueueOfflineActivity(
  payload: Record<string, unknown>,
  ownerUserId?: string | null,
  opts?: EnqueueOfflineOptions,
): Promise<PendingOfflineActivity> {
  const resolvedOwner =
    ownerUserId ?? (typeof payload.logged_by === 'string' && payload.logged_by ? payload.logged_by : null);
  const editingId = opts?.editingId?.trim() ? opts.editingId.trim() : null;
  const existingQueue = await getOfflineQueue(resolvedOwner);
  const matchIdx = findCoalescableActivityIndex(existingQueue, { editingId, ownerUserId: resolvedOwner, payload });
  const existing = matchIdx >= 0 ? existingQueue[matchIdx] : null;

  const existingPayloadId =
    !editingId && typeof existing?.payload?.id === 'string' && existing.payload.id.trim()
      ? existing.payload.id
      : null;
  const nextPayload: Record<string, unknown> = editingId
    ? { ...payload }
    : {
        ...payload,
        id: existingPayloadId ?? (typeof payload.id === 'string' && payload.id ? payload.id : newClientId()),
      };

  const item: PendingOfflineActivity = {
    queueId: existing?.queueId ?? `q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    queuedAt: new Date().toISOString(),
    ownerUserId: resolvedOwner,
    attempts: 0,
    lastError: null,
    lastAttemptAt: null,
    editingId,
    expectedUpdatedAt: existing ? (existing.expectedUpdatedAt ?? opts?.expectedUpdatedAt ?? null) : (opts?.expectedUpdatedAt ?? null),
    // Client-generated primary key makes a retried insert sync idempotent (see offline-sync-core.ts)
    payload: nextPayload,
  };
  requestPersistentStorage();
  await putRecord(STORE_NAME, item);

  if (existing) {
    const oldBlobIds = extractBlobIdsFromPhotoUrls(existing.payload?.photo_urls);
    const nextBlobSet = new Set(extractBlobIdsFromPhotoUrls(nextPayload.photo_urls));
    const removedBlobIds = oldBlobIds.filter((id) => !nextBlobSet.has(id));
    if (removedBlobIds.length > 0) {
      await deleteOfflinePhotoBlobs(removedBlobIds);
    }
  }

  notifyQueueChanged();
  return item;
}

export async function getOfflineQueue(ownerUserId?: string | null): Promise<PendingOfflineActivity[]> {
  try {
    const db = await openSyncDb();
    const list = await new Promise<PendingOfflineActivity[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result ?? []) as PendingOfflineActivity[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return list
      .filter((item) => isOwnedByUser(item, ownerUserId))
      .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  } catch {
    return [];
  }
}

export async function removeOfflineItem(queueId: string): Promise<void> {
  try {
    const db = await openSyncDb();
    const existing = await new Promise<PendingOfflineActivity | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(queueId);
      req.onsuccess = () => resolve(req.result as PendingOfflineActivity | undefined);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(queueId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    const blobIds = extractBlobIdsFromPhotoUrls(existing?.payload?.photo_urls);
    if (blobIds.length > 0) {
      await deleteOfflinePhotoBlobs(blobIds);
    }
    notifyQueueChanged();
  } catch {
    /* ignore */
  }
}

export async function enqueueOfflineReport(
  editingId: string | null,
  payload: Record<string, unknown>,
  ownerUserId?: string | null,
  opts?: { expectedUpdatedAt?: string | null },
): Promise<PendingOfflineReport> {
  const resolvedOwner =
    ownerUserId ?? (typeof payload.submitted_by === 'string' && payload.submitted_by ? payload.submitted_by : null);
  const existingQueue = await getOfflineReports(resolvedOwner);
  const matchIdx = findCoalescableReportIndex(existingQueue, { editingId, ownerUserId: resolvedOwner, payload });
  const existing = matchIdx >= 0 ? existingQueue[matchIdx] : null;
  const existingPayloadId =
    !editingId && typeof existing?.payload?.id === 'string' && existing.payload.id.trim()
      ? existing.payload.id
      : null;

  const nextPayload: Record<string, unknown> = editingId
    ? { ...payload }
    : {
        ...payload,
        id: existingPayloadId ?? (typeof payload.id === 'string' && payload.id ? payload.id : newClientId()),
      };
  const item: PendingOfflineReport = {
    queueId: existing?.queueId ?? `rep-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    queuedAt: new Date().toISOString(),
    ownerUserId: resolvedOwner,
    attempts: 0,
    lastError: null,
    lastAttemptAt: null,
    editingId,
    expectedUpdatedAt: existing ? (existing.expectedUpdatedAt ?? opts?.expectedUpdatedAt ?? null) : (opts?.expectedUpdatedAt ?? null),
    payload: nextPayload,
  };
  requestPersistentStorage();
  await putRecord(REPORT_STORE_NAME, item);
  notifyQueueChanged();
  return item;
}

export async function getOfflineReports(ownerUserId?: string | null): Promise<PendingOfflineReport[]> {
  try {
    const db = await openSyncDb();
    const list = await new Promise<PendingOfflineReport[]>((resolve, reject) => {
      const tx = db.transaction(REPORT_STORE_NAME, 'readonly');
      const req = tx.objectStore(REPORT_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result ?? []) as PendingOfflineReport[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return list
      .filter((item) => isOwnedByUser(item, ownerUserId))
      .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  } catch {
    return [];
  }
}

export async function removeOfflineReport(queueId: string): Promise<void> {
  try {
    const db = await openSyncDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(REPORT_STORE_NAME, 'readwrite');
      tx.objectStore(REPORT_STORE_NAME).delete(queueId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    notifyQueueChanged();
  } catch {
    /* ignore */
  }
}

export async function enqueueOfflineMutation(opts: {
  kind: OfflineMutationKind;
  targetId: string;
  payload: Record<string, unknown>;
  ownerUserId?: string | null;
  expectedUpdatedAt?: string | null;
  expectedStatus?: string | null;
}): Promise<PendingOfflineMutation> {
  const resolvedOwner = opts.ownerUserId?.trim() || null;
  const existingQueue = await getOfflineMutations(resolvedOwner);
  const matchIdx = findCoalescableMutationIndex(existingQueue, {
    kind: opts.kind,
    targetId: opts.targetId,
    ownerUserId: resolvedOwner,
  });
  const existing = matchIdx >= 0 ? existingQueue[matchIdx] : null;

  const item: PendingOfflineMutation = {
    queueId: existing?.queueId ?? `mut-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind: opts.kind,
    targetId: opts.targetId,
    queuedAt: new Date().toISOString(),
    ownerUserId: resolvedOwner,
    attempts: 0,
    lastError: null,
    lastAttemptAt: null,
    expectedUpdatedAt: existing ? (existing.expectedUpdatedAt ?? opts.expectedUpdatedAt ?? null) : (opts.expectedUpdatedAt ?? null),
    expectedStatus: existing ? (existing.expectedStatus ?? opts.expectedStatus ?? null) : (opts.expectedStatus ?? null),
    payload: { ...opts.payload },
  };
  requestPersistentStorage();
  await putRecord(MUTATION_STORE_NAME, item);
  notifyQueueChanged();
  return item;
}

export async function getOfflineMutations(ownerUserId?: string | null): Promise<PendingOfflineMutation[]> {
  try {
    const db = await openSyncDb();
    const list = await new Promise<PendingOfflineMutation[]>((resolve, reject) => {
      const tx = db.transaction(MUTATION_STORE_NAME, 'readonly');
      const req = tx.objectStore(MUTATION_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result ?? []) as PendingOfflineMutation[]);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return list
      .filter((item) => isOwnedByUser(item, ownerUserId))
      .sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
  } catch {
    return [];
  }
}

export async function removeOfflineMutation(queueId: string): Promise<void> {
  try {
    const db = await openSyncDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MUTATION_STORE_NAME, 'readwrite');
      tx.objectStore(MUTATION_STORE_NAME).delete(queueId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    notifyQueueChanged();
  } catch {
    /* ignore */
  }
}

export interface OfflineWorkSummary {
  queued: number;
  drafts: number;
  total: number;
}

/**
 * Counts all queued offline activities, reports, and field mutations belonging to the specified user
 * (or across the device when ownerUserId is omitted).
 */
export async function countOfflineItems(ownerUserId?: string | null): Promise<number> {
  const [acts, reps, muts] = await Promise.all([
    getOfflineQueue(ownerUserId),
    getOfflineReports(ownerUserId),
    getOfflineMutations(ownerUserId),
  ]);
  return acts.length + reps.length + muts.length;
}

/**
 * Summarizes both queued offline items and saved form drafts (with photo blobs) for sign-out warnings.
 */
export async function getOfflineWorkSummary(ownerUserId?: string | null): Promise<OfflineWorkSummary> {
  const [queued, drafts] = await Promise.all([
    countOfflineItems(ownerUserId),
    countActivityDrafts(ownerUserId),
  ]);
  return { queued, drafts, total: queued + drafts };
}

/**
 * Clears queued offline items, saved form drafts, reference snapshots, and stored photo blobs for the
 * specified user (or all items if ownerUserId is omitted).
 * Called on sign-out so queued logs/photos from one account do not linger on shared devices.
 */
export async function clearOfflineQueues(ownerUserId?: string | null): Promise<void> {
  try {
    const [acts, reps, muts] = await Promise.all([
      getOfflineQueue(ownerUserId),
      getOfflineReports(ownerUserId),
      getOfflineMutations(ownerUserId),
    ]);
    const db = await openSyncDb();
    const [allBlobs, allDrafts, allSnapshots] = await Promise.all([
      new Promise<StoredPhotoBlobRecord[]>((resolve, reject) => {
        const tx = db.transaction(PHOTO_BLOB_STORE, 'readonly');
        const req = tx.objectStore(PHOTO_BLOB_STORE).getAll();
        req.onsuccess = () => resolve((req.result ?? []) as StoredPhotoBlobRecord[]);
        req.onerror = () => reject(req.error);
      }),
      new Promise<ActivityFormDraft[]>((resolve, reject) => {
        const tx = db.transaction(DRAFT_STORE_NAME, 'readonly');
        const req = tx.objectStore(DRAFT_STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result ?? []) as ActivityFormDraft[]);
        req.onerror = () => reject(req.error);
      }),
      new Promise<FieldReferenceSnapshot[]>((resolve, reject) => {
        const tx = db.transaction(REF_SNAPSHOT_STORE, 'readonly');
        const req = tx.objectStore(REF_SNAPSHOT_STORE).getAll();
        req.onsuccess = () => resolve((req.result ?? []) as FieldReferenceSnapshot[]);
        req.onerror = () => reject(req.error);
      }),
    ]);

    const cleanOwner = ownerUserId?.trim() || '';
    const blobsToDelete = allBlobs.filter((b) => !cleanOwner || b.ownerUserId === cleanOwner);
    const draftsToDelete = allDrafts.filter((d) => !cleanOwner || d.ownerUserId === cleanOwner);
    const snapshotsToDelete = allSnapshots.filter((s) => !cleanOwner || s.userId === cleanOwner);

    if (typeof window !== 'undefined') {
      try {
        const lastUser = window.localStorage.getItem(FIELD_LAST_USER_KEY)?.trim() ?? '';
        if (!cleanOwner || lastUser === cleanOwner) {
          window.localStorage.removeItem(FIELD_LAST_USER_KEY);
        }
      } catch {
        /* ignore */
      }
    }

    if (
      acts.length === 0 &&
      reps.length === 0 &&
      muts.length === 0 &&
      blobsToDelete.length === 0 &&
      draftsToDelete.length === 0 &&
      snapshotsToDelete.length === 0
    ) {
      db.close();
      return;
    }

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(
        [STORE_NAME, REPORT_STORE_NAME, MUTATION_STORE_NAME, PHOTO_BLOB_STORE, DRAFT_STORE_NAME, REF_SNAPSHOT_STORE],
        'readwrite',
      );
      const actStore = tx.objectStore(STORE_NAME);
      const repStore = tx.objectStore(REPORT_STORE_NAME);
      const mutStore = tx.objectStore(MUTATION_STORE_NAME);
      const blobStore = tx.objectStore(PHOTO_BLOB_STORE);
      const draftStore = tx.objectStore(DRAFT_STORE_NAME);
      const snapStore = tx.objectStore(REF_SNAPSHOT_STORE);
      for (const a of acts) actStore.delete(a.queueId);
      for (const r of reps) repStore.delete(r.queueId);
      for (const m of muts) mutStore.delete(m.queueId);
      for (const b of blobsToDelete) blobStore.delete(b.blobId);
      for (const d of draftsToDelete) draftStore.delete(d.draftKey);
      for (const s of snapshotsToDelete) snapStore.delete(s.userId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    notifyQueueChanged();
  } catch {
    /* ignore */
  }
}
