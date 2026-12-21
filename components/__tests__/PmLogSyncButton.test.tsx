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
    syncMock.mockResolvedValue({ completed: 2, review: [], failed: 0, firstError: null });
    render(<PmLogSyncButton month="2026-12" today="2026-12-17" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Marked 2 PM tasks done from activity logs.');
    expect(syncMock).toHaveBeenCalledWith(expect.any(Function), { from: '2026-12-01', to: '2026-12-17' }, []);
    expect(refreshMock).toHaveBeenCalled();
  });

  it('lists unresolvable legacy activity for review without moving the link', async () => {
    syncMock.mockResolvedValue({completed:0, review:['Dec 17 · Pavia Plant'], failed:0, firstError:null});
    render(<PmLogSyncButton month="2026-12" today="2026-12-18" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    expect(await screen.findByText('Dec 17 · Pavia Plant')).toBeInTheDocument();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('says so when nothing matches and does not refresh', async () => {
    syncMock.mockResolvedValue({ completed: 0, review: [], failed: 0, firstError: null });
    render(<PmLogSyncButton month="2026-11" today="2026-12-17" activityTypes={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Sync from logs' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('No planned PM tasks have a matching activity log.'));
    expect(syncMock).toHaveBeenCalledWith(expect.any(Function), { from: '2026-11-01', to: '2026-11-30' }, []);
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('shows the error when the sync cannot run', async () => {
    syncMock.mockResolvedValue({ completed: 0, review: [], failed: 0, firstError: 'permission denied' });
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
