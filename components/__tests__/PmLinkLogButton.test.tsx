import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PmLinkLogButton from '@/components/pm/PmLinkLogButton';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/lib/supabase/client', () => ({ supabaseBrowser: () => ({}) }));

const fetchCandidates = vi.fn();
const linkLog = vi.fn();
vi.mock('@/lib/pm-manual-link-api', () => ({
  fetchPmLinkCandidates: (...a: unknown[]) => fetchCandidates(...a),
  linkLogToPmTask: (...a: unknown[]) => linkLog(...a),
}));

const task = {
  id: 't1', activity_type: 'genset_monitoring', title: 'Genset PMS', locations: ['Pavia Plant'],
  scheduled_date: '2026-12-10', status: 'planned',
};
const candidate = {
  log: { id: 'a1', activity_type: 'genset_monitoring', activity_date: '2026-12-17', site_or_well: 'Pavia Plant · Genset', status: 'submitted' },
  offsetDays: 7,
  siteMatch: true,
  verifiedSite: true,
  movesFrom: null,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('PmLinkLogButton', () => {
  it('only shows for a planned PM', () => {
    render(<PmLinkLogButton task={{ ...task, status: 'done' }} activityTypes={[]} />);
    expect(screen.queryByRole('button', { name: 'Link a log' })).toBeNull();
  });

  it('lists matching logs and links the chosen one, then refreshes', async () => {
    fetchCandidates.mockResolvedValue({ candidates: [candidate], skipped: [], error: null });
    linkLog.mockResolvedValue({ ok: true, errorMessage: null });
    render(<PmLinkLogButton task={task} activityTypes={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link a log' }));
    expect(await screen.findByText('2026-12-17')).toBeTruthy();
    expect(screen.getByText('7 days later')).toBeTruthy();
    expect(screen.getByText('Same site')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Link & mark done' }));
    await waitFor(() => expect(linkLog).toHaveBeenCalledWith(expect.any(Function), task, candidate.log));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it('shows why nothing was linked and does not refresh', async () => {
    fetchCandidates.mockResolvedValue({ candidates: [candidate], skipped: [], error: null });
    linkLog.mockResolvedValue({ ok: false, errorMessage: 'This PM is no longer planned.' });
    render(<PmLinkLogButton task={task} activityTypes={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link a log' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Link & mark done' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it('explains the empty case and points to the status menu', async () => {
    fetchCandidates.mockResolvedValue({
      candidates: [],
      skipped: [{ log: { ...candidate.log, id: 'z' }, reason: 'already linked to another PM' }],
      error: null,
    });
    render(<PmLinkLogButton task={task} activityTypes={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link a log' }));
    expect(await screen.findByText('No matching logs')).toBeTruthy();
    expect(screen.getByText(/already linked to another PM/)).toBeTruthy();
    expect(screen.getByText(/Sync from logs/)).toBeTruthy();
  });

  it('tells the user when choosing a log moves it off another PM', async () => {
    fetchCandidates.mockResolvedValue({
      candidates: [{ ...candidate, movesFrom: { id: 'dec24', scheduled_date: '2026-12-24', status: 'planned' } }],
      skipped: [],
      error: null,
    });
    render(<PmLinkLogButton task={task} activityTypes={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Link a log' }));
    expect(await screen.findByText(/Moves from the PM of 2026-12-24/)).toBeTruthy();
  });
});
