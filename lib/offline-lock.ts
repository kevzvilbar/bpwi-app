/**
 * Cross-tab outbox locking. Keeps zero `@/` imports so Node's native test runner executes it directly.
 */

/** One lock name for bulk flushes and single-item retries, so no two of them ever overlap. */
export const OUTBOX_LOCK = 'bpwi-outbox-flush';

type WebLocksLike = {
  request: <T>(
    name: string,
    options: { ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<T> | T,
  ) => Promise<T>;
};

const fallbackActiveLocks = new Set<string>();
const fallbackReleaseListeners = new Map<string, Set<() => void>>();

function isWebLocksLike(value: unknown): value is WebLocksLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    'request' in value &&
    typeof (value as { request?: unknown }).request === 'function'
  );
}

function resolveWebLocks(locksOverride?: WebLocksLike | null): WebLocksLike | null {
  if (locksOverride !== undefined) return locksOverride;
  const navLocks: unknown =
    typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null;
  return isWebLocksLike(navLocks) ? navLocks : null;
}

function notifyFallbackLockReleased(lockName: string): void {
  const listeners = fallbackReleaseListeners.get(lockName);
  if (!listeners) return;
  fallbackReleaseListeners.delete(lockName);
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      /* ignore listener failure */
    }
  }
}

/**
 * Coordinates outbox flushes across browser tabs/PWA windows via the Web Locks API
 * (`navigator.locks.request(name, { ifAvailable: true })`) with a per-tab fallback when unavailable.
 * If another tab already holds the lock, returns `fallbackResult` immediately without duplicating uploads.
 */
export async function withOutboxFlushLock<T>(
  lockName: string,
  fn: () => Promise<T>,
  fallbackResult: T,
  locksOverride?: WebLocksLike | null,
): Promise<T> {
  const locks = resolveWebLocks(locksOverride);

  if (locks && typeof locks.request === 'function') {
    return locks.request(lockName, { ifAvailable: true }, async (lock) => {
      if (!lock) return fallbackResult;
      return fn();
    });
  }

  if (fallbackActiveLocks.has(lockName)) {
    return fallbackResult;
  }
  fallbackActiveLocks.add(lockName);
  try {
    return await fn();
  } finally {
    fallbackActiveLocks.delete(lockName);
    notifyFallbackLockReleased(lockName);
  }
}

/**
 * Waits for the current holder of `lockName` to release the lock, then invokes `onRelease` once.
 * Returns a cancel function when lock-release observation is supported (Web Locks API or an active
 * in-tab fallback lock), or `null` when release cannot be observed directly.
 */
export function watchOutboxLockRelease(
  onRelease: () => void,
  lockName = OUTBOX_LOCK,
  locksOverride?: WebLocksLike | null,
): (() => void) | null {
  const locks = resolveWebLocks(locksOverride);

  if (locks && typeof locks.request === 'function') {
    let cancelled = false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const options = controller ? { signal: controller.signal } : {};
    void locks
      .request(lockName, options, () => {
        if (!cancelled) onRelease();
      })
      .catch(() => {
        /* ignore AbortError when watcher is cancelled */
      });
    return () => {
      cancelled = true;
      controller?.abort();
    };
  }

  if (!fallbackActiveLocks.has(lockName)) {
    return null;
  }

  let listeners = fallbackReleaseListeners.get(lockName);
  if (!listeners) {
    listeners = new Set();
    fallbackReleaseListeners.set(lockName, listeners);
  }
  listeners.add(onRelease);
  return () => {
    const current = fallbackReleaseListeners.get(lockName);
    if (!current) return;
    current.delete(onRelease);
    if (current.size === 0) fallbackReleaseListeners.delete(lockName);
  };
}

/**
 * Runs a user-initiated retry of one queued item under the outbox lock. The item is re-read inside the lock:
 * if another tab already synced or discarded it, nothing is sent again (and it is not written back).
 */
export async function runLockedItemRetry<I, R>(
  readLatest: () => Promise<I | null>,
  run: (item: I) => Promise<R>,
  results: { busy: R; gone: R },
  locksOverride?: Parameters<typeof withOutboxFlushLock>[3],
): Promise<R> {
  return withOutboxFlushLock(
    OUTBOX_LOCK,
    async () => {
      const latest = await readLatest();
      return latest ? run(latest) : results.gone;
    },
    results.busy,
    locksOverride,
  );
}
