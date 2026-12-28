import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { OngoingWork } from '@/components/activities/OngoingWork';
import type { FacilityStatus } from '@/lib/facility-outage';
import type { WorkOrder } from '@/lib/ongoing-work';

const outage: FacilityStatus = {
  site: 'Pavia Plant', state: 'shutdown', activityId: 'event', since: '2026-01-01T08:00:00+08:00', cause: '',
};
const order: WorkOrder = {
  id: 'jo', jo_number: 'JO-1', title: 'Replace coupling', status: 'in_progress', site_or_well: outage.site,
  source_activity_id: 'event', assigned_operator_ids: [],
};

it('keeps the restoration action available when a repair is completed and removes it on genset power', () => {
  const restore = vi.fn();
  const { rerender } = render(<OngoingWork facilities={[outage]} orders={[{ ...order, status: 'completed' }]} restore={restore} />);
  fireEvent.click(screen.getByRole('button', { name: 'Log restoration' }));
  expect(restore).toHaveBeenCalledWith(outage);
  rerender(<OngoingWork facilities={[{ ...outage, state: 'on_genset', activityId: 'restart' }]} orders={[order]} restore={restore} />);
  expect(screen.getByText('Running on genset')).toBeInTheDocument();
  expect(screen.queryByText('Log restoration')).toBeNull();
  expect(screen.getByText(/Open work orders/)).toBeInTheDocument();
});

it('shows a repair only once when a follow-up is issued', () => {
  const work = [{ id: 'event', activity_date: '2026-01-01', site_or_well: 'Plant', activity_type: 'equipment_repair' }];
  const { rerender } = render(<OngoingWork unassigned={work} />);
  expect(screen.getByText(/Needs follow-up/)).toBeInTheDocument();
  rerender(<OngoingWork unassigned={work} orders={[order]} />);
  expect(screen.queryByText(/Needs follow-up/)).toBeNull();
  expect(screen.getByText(/Open work orders/)).toBeInTheDocument();
});
