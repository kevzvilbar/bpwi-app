import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OfflineSyncBanner from '@/components/OfflineSyncBanner';
import type { PendingOfflineActivity } from '@/lib/offline-queue';

const getOfflineQueueMock = vi.fn<() => Promise<PendingOfflineActivity[]>>();
const getOfflineReportsMock = vi.fn(async () => []);
const getOfflineMutationsMock = vi.fn(async () => []);
const retrySingleOfflineActivityMock = vi.fn(async () => ({ row: { id: 'act-1' }, error: null }));
const removeOfflineItemMock = vi.fn(async () => undefined);
const flushOfflineQueueMock = vi.fn(async () => ({ synced: [], failed: 0, errors: [] }));
const flushOfflineReportsMock = vi.fn(async () => ({ synced: 0, failed: 0, errors: [] }));
const flushOfflineMutationsMock = vi.fn(async () => ({ synced: 0, failed: 0, errors: [] }));

const getStorageEstimateMock = vi.fn<() => Promise<{ usage: number; quota: number; percentUsed: number } | null>>(async () => null);
const requestPersistentStorageMock = vi.fn<() => Promise<boolean | null>>(async () => true);

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({}),
}));

vi.mock('@/lib/offline-queue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/offline-queue')>();
  return {
    ...actual,
    getOfflineQueue: () => getOfflineQueueMock(),
    getOfflineReports: () => getOfflineReportsMock(),
    getOfflineMutations: () => getOfflineMutationsMock(),
    retrySingleOfflineActivity: (...args: unknown[]) => retrySingleOfflineActivityMock(...(args as [])),
    retrySingleOfflineReport: vi.fn(async () => ({ ok: true, error: null })),
    retrySingleOfflineMutation: vi.fn(async () => ({ ok: true, error: null })),
    removeOfflineItem: (...args: unknown[]) => removeOfflineItemMock(...(args as [])),
    removeOfflineReport: vi.fn(async () => undefined),
    removeOfflineMutation: vi.fn(async () => undefined),
    flushOfflineQueue: () => flushOfflineQueueMock(),
    flushOfflineReports: () => flushOfflineReportsMock(),
    flushOfflineMutations: () => flushOfflineMutationsMock(),
    flushAllOfflineWork: async () => ({
      activities: await flushOfflineQueueMock(),
      reports: await flushOfflineReportsMock(),
      mutations: await flushOfflineMutationsMock(),
      locked: false,
    }),
    getPersistentStorageState: () => null,
    getStorageEstimate: () => getStorageEstimateMock(),
    requestPersistentStorage: () => requestPersistentStorageMock(),
  };
});

const CONFLICT_ACT: PendingOfflineActivity = {
  queueId: 'q-conflict-1',
  queuedAt: '2026-12-03T08:00:00Z',
  ownerUserId: 'user-1',
  attempts: 1,
  lastError: 'Conflict: this record was updated by someone else while you were offline. Refresh and review before retrying.',
  editingId: 'act-1',
  expectedUpdatedAt: '2026-12-03T07:00:00Z',
  payload: {
    activity_type: 'leak_repair',
    activity_date: '2026-12-03',
    site_or_well: 'Pavia Main',
    notes: 'Local offline edit',
  },
};

describe('OfflineSyncBanner conflict resolution UX', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
    getOfflineQueueMock.mockResolvedValue([CONFLICT_ACT]);
    getOfflineReportsMock.mockResolvedValue([]);
    getOfflineMutationsMock.mockResolvedValue([]);
    requestPersistentStorageMock.mockResolvedValue(true);
    flushOfflineQueueMock.mockResolvedValue({
      synced: [],
      failed: 1,
      errors: [{ queueId: 'q-conflict-1', message: CONFLICT_ACT.lastError! }],
    } as never);
  });

  it('displays conflict badge & overwrite flow and invokes forceOverwrite on confirmation', async () => {
    const user = userEvent.setup();
    render(<OfflineSyncBanner userId="user-1" />);

    await screen.findByText(/1 conflict/i);
    expect(screen.getByText('Conflict')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Overwrite Server' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh Page' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Overwrite Server' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Overwrite' }));

    await waitFor(() => {
      expect(retrySingleOfflineActivityMock).toHaveBeenCalledWith(
        expect.anything(),
        CONFLICT_ACT,
        { forceOverwrite: true },
      );
    });
  });

  it('allows discarding a conflicted item after two-step confirmation', async () => {
    const user = userEvent.setup();
    render(<OfflineSyncBanner userId="user-1" />);

    await screen.findByText('Conflict');
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await user.click(screen.getByRole('button', { name: 'Confirm discard' }));

    await waitFor(() => {
      expect(removeOfflineItemMock).toHaveBeenCalledWith('q-conflict-1');
    });
  });
});

describe('OfflineSyncBanner sync feedback and storage warnings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true });
    getOfflineQueueMock.mockResolvedValue([{ ...CONFLICT_ACT, attempts: 0, lastError: null }]);
    getOfflineReportsMock.mockResolvedValue([]);
    getOfflineMutationsMock.mockResolvedValue([]);
    getStorageEstimateMock.mockResolvedValue(null);
    flushOfflineQueueMock.mockResolvedValue({ synced: [], failed: 0, errors: [] } as never);
  });

  it('tells the user when Sync Now is skipped because another tab holds the lock', async () => {
    const user = userEvent.setup();
    const queue = await import('@/lib/offline-queue');
    const spy = vi.spyOn(queue, 'flushAllOfflineWork').mockResolvedValue({
      activities: { synced: [], failed: 0, errors: [] },
      reports: { synced: 0, failed: 0, errors: [] },
      mutations: { synced: 0, failed: 0, errors: [] },
      skippedDueToLock: true,
    });
    render(<OfflineSyncBanner userId="user-1" />);
    const button = await screen.findByRole('button', { name: /Sync Now/ });
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.queryByText(/already syncing/i)).not.toBeInTheDocument();
    await user.click(button);
    expect(await screen.findByText(/already syncing/i)).toBeInTheDocument();
    spy.mockRestore();
  });

  it('warns when device storage is almost full, even with nothing queued', async () => {
    getOfflineQueueMock.mockResolvedValue([]);
    getStorageEstimateMock.mockResolvedValue({ usage: 950e6, quota: 1000e6, percentUsed: 95 });
    render(<OfflineSyncBanner userId="user-1" />);
    expect(await screen.findByText(/storage is almost full/i)).toBeInTheDocument();
  });
});
