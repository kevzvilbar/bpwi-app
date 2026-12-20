import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import SiteActivityHistory from '@/components/SiteActivityHistory';
import PaviaShiftHistory from '@/components/pavia-plant/PaviaShiftHistory';

const rpc = vi.fn();
vi.mock('@/lib/supabase/client', () => ({ supabaseBrowser: () => ({ rpc }) }));

it('shows Manila dates, keeps unit lists folded and opens the right logger', async () => {
  const onLog = vi.fn();
  rpc.mockResolvedValueOnce({ data: [
    ...['BF5', 'BF2'].map(unit_name => ({
      task: 'bag_filter_replacement', unit_name, log_date: '2026-12-03', finished_at: '2026-12-02T21:30:00Z',
    })),
    { task: 'backwash', unit_name: 'MMF 2', log_date: '2026-11-30', finished_at: null },
  ] });
  render(<PaviaShiftHistory today="2026-12-03" onLog={onLog} />);
  const units = await screen.findByText('BF2, BF5');
  expect(units.closest('summary')).toHaveTextContent(/Today.*5:30 AM/i);
  expect(screen.getByText('MMF backwash').closest('summary')).toHaveTextContent('3 days ago');
  expect(screen.getByText('BF12')).not.toBeVisible();
  expect(screen.getByText('Chlorine refill')).not.toBeVisible();
  fireEvent.click(units);
  expect(screen.getByText('BF12')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Log MMF backwash' }));
  expect(onLog).toHaveBeenCalledWith('backwash');
  rpc.mockResolvedValueOnce({ error: { code: 'offline' } });
  fireEvent(window, new Event('bpwi-offline-activity-synced'));
  expect(await screen.findByRole('status')).toHaveTextContent('Showing the previous results');
  expect(units).toBeVisible();
});

it('can hide MMF and bag filter rows (the Pavia page has Equipment Health) and still logs the other tasks', async () => {
  const onLog = vi.fn();
  rpc.mockResolvedValueOnce({ data: [
    { task: 'bag_filter_replacement', unit_name: 'BF1', log_date: '2026-12-03', finished_at: null },
    { task: 'chlorine_refill', unit_name: '', log_date: '2026-12-02', finished_at: null },
  ] });
  render(<PaviaShiftHistory today="2026-12-03" onLog={onLog} showEquipment={false} />);
  expect(await screen.findByText('Chlorine refill')).toBeInTheDocument();
  expect(screen.queryByText('MMF backwash')).toBeNull();
  expect(screen.queryByText('Bag filter replacement')).toBeNull();
  fireEvent.click(screen.getByText(/Water checks, chemicals/));
  fireEvent.click(screen.getByRole('button', { name: 'Log Chlorine refill' }));
  expect(onLog).toHaveBeenCalledWith('chlorine_refill');
});

it('identifies a missing migration and retries without inventing dates', async () => {
  rpc.mockResolvedValueOnce({ error: { code: 'PGRST202' } }).mockResolvedValueOnce({ data: [] });
  render(<PaviaShiftHistory today="2026-12-03" />);
  expect(await screen.findByRole('status')).toHaveTextContent('migration 095');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect((await screen.findByText('MMF backwash')).closest('summary')).toHaveTextContent('No log found');
});

it('keeps site history folded and skips flagged work and wash-only restocks', () => {
  const activity = {
    activity_date: '2026-12-01', completed_at: null, site_or_well: 'Wakeboard Plant',
    status: 'submitted' as const, activity_type: 'bag_filter_replacement', details: { newCount: 1 },
  };
  render(<SiteActivityHistory today="2026-12-03" activities={[
    activity, { ...activity, activity_date: '2026-12-03', status: 'flagged' },
    { ...activity, activity_date: '2026-12-02', details: { washedReturnedCount: 2 } },
  ]} />);
  expect(screen.getByText('2 days ago')).not.toBeVisible();
  fireEvent.click(screen.getByText(/Last logged by activity/));
  expect(screen.getByText('2 days ago')).toBeVisible();
  expect(screen.getByText('Wakeboard Plant')).toBeVisible();
});
