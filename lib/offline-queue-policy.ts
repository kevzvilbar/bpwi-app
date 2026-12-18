import { classifySyncError } from './error-utils.ts';

export type OfflineMutationKind = 'pm_task_status' | 'shift_handover' | 'job_order_status' | 'pavia_daily_reading';
type Row = Record<string, unknown>;

/**
 * Determines whether a queued offline record belongs to the given signed-in user.
 * Prevents queued field logs/reports on a shared device from syncing under another user's session.
 * Fails closed when `userId` is provided and the item has no explicit owner attribution.
 */
export function isOwnedByUser(
  item: { ownerUserId?: string | null; payload?: Row },
  userId?: string | null,
): boolean {
  if (!userId || !userId.trim()) return true;
  if (typeof item.ownerUserId === 'string' && item.ownerUserId.trim()) {
    return item.ownerUserId === userId;
  }
  const payload = item.payload ?? {};
  const payloadOwner =
    (typeof payload.logged_by === 'string' && payload.logged_by.trim() ? payload.logged_by : null) ??
    (typeof payload.submitted_by === 'string' && payload.submitted_by.trim() ? payload.submitted_by : null);
  if (payloadOwner) {
    return payloadOwner === userId;
  }
  return false;
}

/** True when a sync error indicates an optimistic-concurrency version or status conflict. */
export function isSyncConflictError(message: string | null | undefined): boolean {
  return Boolean(message && classifySyncError(message) === 'conflict');
}

/** Finds an existing queued activity that represents the same create or edit so repeated offline saves coalesce cleanly. */
export function findCoalescableActivityIndex<
  T extends { editingId?: string | null; ownerUserId?: string | null; payload?: Row },
>(
  queue: T[],
  candidate: { editingId?: string | null; ownerUserId?: string | null; payload?: Row },
): number {
  const cleanEditId = candidate.editingId?.trim() || '';
  if (cleanEditId) {
    return queue.findIndex(
      (item) => (item.editingId?.trim() || '') === cleanEditId && isOwnedByUser(item, candidate.ownerUserId),
    );
  }
  const candId = typeof candidate.payload?.id === 'string' ? candidate.payload.id.trim() : '';
  if (!candId) return -1;
  return queue.findIndex(
    (item) =>
      !(item.editingId?.trim() || '') &&
      typeof item.payload?.id === 'string' &&
      item.payload.id.trim() === candId &&
      isOwnedByUser(item, candidate.ownerUserId),
  );
}

function normalizedOwnerOpId(payload: Row | undefined): string {
  return typeof payload?.operator_id === 'string' && payload.operator_id.trim() ? payload.operator_id.trim() : '';
}

/** Finds an existing queued accomplishment report for the same row ID or (operator + report_date) draft. */
export function findCoalescableReportIndex<
  T extends { editingId: string | null; ownerUserId?: string | null; payload?: Row },
>(
  queue: T[],
  candidate: { editingId: string | null; ownerUserId?: string | null; payload?: Row },
): number {
  const cleanEditId = candidate.editingId?.trim() || '';
  if (cleanEditId) {
    return queue.findIndex(
      (item) => (item.editingId?.trim() || '') === cleanEditId && isOwnedByUser(item, candidate.ownerUserId),
    );
  }
  const candDate = typeof candidate.payload?.report_date === 'string' ? candidate.payload.report_date.trim() : '';
  if (!candDate) return -1;
  const candOpId = normalizedOwnerOpId(candidate.payload);
  return queue.findIndex(
    (item) =>
      !(item.editingId?.trim() || '') &&
      typeof item.payload?.report_date === 'string' &&
      item.payload.report_date.trim() === candDate &&
      normalizedOwnerOpId(item.payload) === candOpId &&
      isOwnedByUser(item, candidate.ownerUserId),
  );
}

/** Finds an existing queued status mutation targeting the same record (excluding append-only shift handovers). */
export function findCoalescableMutationIndex<
  T extends { kind: OfflineMutationKind; targetId: string; ownerUserId?: string | null },
>(
  queue: T[],
  candidate: { kind: OfflineMutationKind; targetId: string; ownerUserId?: string | null },
): number {
  if (candidate.kind === 'shift_handover') return -1;
  return queue.findIndex(
    (item) =>
      item.kind === candidate.kind &&
      item.targetId === candidate.targetId &&
      isOwnedByUser(item, candidate.ownerUserId),
  );
}

/** Maximum automatic retry attempts before pausing auto-sync and flagging an item as needing operator attention. */
export const MAX_OFFLINE_SYNC_ATTEMPTS = 8;

const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 5 * 60_000;

/** Exponential backoff delay (5s -> 10s -> 20s -> 40s -> 80s -> 160s -> 300s cap) based on failed attempt count. */
export function computeBackoffDelayMs(attempts: number): number {
  if (!Number.isFinite(attempts) || attempts <= 0) return 0;
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.floor(attempts) - 1));
}

/** True when a queued item has hit the retry cap or hit an optimistic-concurrency conflict and requires manual attention. */
export function isItemNeedsAttention(item: { attempts?: number; lastError?: string | null }): boolean {
  if (isSyncConflictError(item.lastError)) return true;
  return (item.attempts ?? 0) >= MAX_OFFLINE_SYNC_ATTEMPTS;
}

/**
 * True when a queued item is eligible for automatic background retry:
 * - Not paused for manual attention (conflict or >= MAX_OFFLINE_SYNC_ATTEMPTS)
 * - Backoff window since `lastAttemptAt` has elapsed
 */
export function isItemReadyForAutoRetry(
  item: { attempts?: number; lastAttemptAt?: string | null; lastError?: string | null },
  nowMs = Date.now(),
): boolean {
  if (isItemNeedsAttention(item)) return false;
  const attempts = item.attempts ?? 0;
  if (attempts <= 0 || !item.lastAttemptAt) return true;
  const lastMs = Date.parse(item.lastAttemptAt);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= computeBackoffDelayMs(attempts);
}

/** A bulk manual sync can retry network failures, but only individual review can resolve conflicts. */
export function shouldFlushItem(
  item: Parameters<typeof isItemReadyForAutoRetry>[0],
  manual: boolean,
  nowMs: number,
): boolean {
  return manual ? !isSyncConflictError(item.lastError) : isItemReadyForAutoRetry(item, nowMs);
}

/** Returns the earliest valid ISO `queuedAt` timestamp across queued items, or `null`. */
export function getOldestQueuedAt(items: ReadonlyArray<{ queuedAt?: string | null }>): string | null {
  let oldestIso: string | null = null;
  let oldestMs = Infinity;
  for (const item of items) {
    if (!item.queuedAt) continue;
    const ms = Date.parse(item.queuedAt);
    if (Number.isFinite(ms) && ms < oldestMs) {
      oldestMs = ms;
      oldestIso = item.queuedAt;
    }
  }
  return oldestIso;
}

/** Formats the elapsed age of the oldest queued item for field status visibility (e.g. "just now", "14m ago", "2h 10m ago"). */
export function formatQueueAgeLabel(oldestIso: string | null, nowMs = Date.now()): string {
  if (!oldestIso) return '';
  const ms = Date.parse(oldestIso);
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const hours = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  if (hours < 24) return remMin > 0 ? `${hours}h ${remMin}m ago` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
