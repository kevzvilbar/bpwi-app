// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const syncMock = vi.fn();
const refreshMock = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: refreshMock }) }));
vi.mock('@/lib/supabase/client', () => ({ supabaseBrowser: () => ({}) }));
vi.mock('@/lib/pm-activity-sync-api', () => ({ syncPmTasksFromActivityLogs: (...a: unknown[]) => syncMock(...a) }));

import PmLogSyncButton from '@/components/pm/PmLogSyncButton';

describe('PmLogSyncButton', () => {
  beforeEach(() => {
    syncMock.mockReset();
    refreshMock.mockReset();
  });
  afterEach(() => cleanup());

  it('syncs the visible month up to today and refreshes the schedule', async () => {
    syncMock.mockResolvedValue({ completed: 2, relinked: 0, reopened: 0, failed: 0, firstError: null });
    render(<PmLogSyncButton month="2026-12" today="2026-12-17" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Marked 2 PM tasks done from activity logs.');
    expect(syncMock).toHaveBeenCalledWith(expect.any(Function), { from: '2026-11-30', to: '2026-12-17' }, []);
    expect(refreshMock).toHaveBeenCalled();
  });

  it('reports reopened wrong-day PM tasks and refreshes the schedule', async () => {
    syncMock.mockResolvedValue({ completed: 1, relinked: 1, reopened: 1, failed: 0, firstError: null });
    render(<PmLogSyncButton month="2026-12" today="2026-12-18" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Marked 1 PM task done from activity logs (1 moved from the wrong day, 1 wrong-day task reopened).',
    );
    expect(refreshMock).toHaveBeenCalled();
  });

  it('refreshes when only a wrong-day PM was reopened without new completions', async () => {
    syncMock.mockResolvedValue({ completed: 0, relinked: 1, reopened: 1, failed: 0, firstError: null });
    render(<PmLogSyncButton month="2026-12" today="2026-12-18" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Reopened 1 wrong-day PM task (1 log relinked).');
    expect(refreshMock).toHaveBeenCalled();
  });

  it('says so when nothing matches and does not refresh', async () => {
    syncMock.mockResolvedValue({ completed: 0, relinked: 0, reopened: 0, failed: 0, firstError: null });
    render(<PmLogSyncButton month="2026-11" today="2026-12-17" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('No planned PM tasks have a matching activity log.'));
    expect(syncMock).toHaveBeenCalledWith(expect.any(Function), { from: '2026-10-31', to: '2026-11-30' }, []);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('shows the error when the sync cannot run', async () => {
    syncMock.mockResolvedValue({ completed: 0, relinked: 0, reopened: 0, failed: 0, firstError: 'permission denied' });
    render(<PmLogSyncButton month="2026-12" today="2026-12-17" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Could not sync: permission denied');
  });

  it('has nothing to sync for a future month', async () => {
    render(<PmLogSyncButton month="2027-01" today="2026-12-17" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    expect(screen.getByRole('status')).toHaveTextContent('Nothing to sync yet for this month.');
    expect(syncMock).not.toHaveBeenCalled();
  });
});
