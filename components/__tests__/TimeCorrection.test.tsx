import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TimeCorrection from '@/components/activities/TimeCorrection';
import type { DailyActivityRow } from '@/lib/activity-types';

const correct = vi.fn();
vi.mock('@/lib/browser/activity-ops-api', () => ({ correctActivityTime: (c: unknown) => correct(c) }));

const act = {
  id: 'a1', activity_type: 'facility_outage', status: 'submitted', activity_date: '2026-12-28',
  started_at: null, completed_at: '2026-12-28T08:30:00+08:00',
} as unknown as DailyActivityRow;

describe('TimeCorrection', () => {
  beforeEach(() => correct.mockReset().mockResolvedValue(null));

  it('saves the new date and time with a reason', async () => {
    const onCorrected = vi.fn();
    render(<TimeCorrection act={act} onCorrected={onCorrected} />);
    fireEvent.click(screen.getByRole('button', { name: 'Correct date/time' }));
    expect(screen.queryByLabelText(/Start time/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Date/), { target: { value: '2026-12-27' } });
    expect(screen.getByText(/original shift and area/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Shutdown time/), { target: { value: '22:00' } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Stopped last night' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(onCorrected).toHaveBeenCalledWith('2026-12-27'));
    expect(correct).toHaveBeenCalledWith({
      activityId: 'a1', date: '2026-12-27', startedAt: null, reason: 'Stopped last night',
      completedAt: new Date('2026-12-27T22:00:00+08:00').toISOString(),
    });
  });

  it('discards abandoned corrections when reopened', () => {
    render(<TimeCorrection act={act} />);
    fireEvent.click(screen.getByText('Correct date/time'));
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Discard me' } });
    fireEvent.change(screen.getByLabelText(/Shutdown time/), { target: { value: '14:05' } });
    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByText('Correct date/time'));
    expect(screen.getByLabelText(/Reason/)).toHaveValue('');
    expect(screen.getByLabelText(/Shutdown time/)).toHaveValue('08:30');
  });

  it('is not offered on a verified log', () => {
    render(<TimeCorrection act={{ ...act, status: 'verified' }} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
