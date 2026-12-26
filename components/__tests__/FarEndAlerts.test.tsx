import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import FarEndAlerts from '@/components/pressure/FarEndAlerts';

const point = { id: 'p', name: 'Blk 12', area: 'BAR', minimum: 5 };

it('lists low and missing far-end points with a log link only for loggers', () => {
  const alerts = [
    { point, status: 'low' as const, latest: { id: '1', point: 'p', name: 'Blk 12', area: 'BAR' as const, date: '2026-12-22', time: null, psi: 2, minimum: 5 } },
    { point: { ...point, id: 'q', name: 'Blk 40' }, status: 'missing' as const, latest: null },
  ];
  const { rerender } = render(<FarEndAlerts alerts={alerts} canLog />);
  expect(screen.getByText(/1 below minimum/)).toBeVisible();
  expect(screen.getByText('2 PSI (min 5)')).toBeVisible();
  expect(screen.getByText('No reading today')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Log pressure' })).toHaveAttribute('href', '/activities?log=pressure');
  rerender(<FarEndAlerts alerts={alerts} canLog={false} />);
  expect(screen.queryByRole('link', { name: 'Log pressure' })).toBeNull();
  rerender(<FarEndAlerts alerts={[]} canLog />);
  expect(screen.queryByRole('region')).toBeNull();
});

it('shrinks to a one-line reminder when nothing is low', () => {
  render(<FarEndAlerts alerts={[{ point, status: 'missing', latest: null }]} canLog />);
  expect(screen.getByRole('region')).toHaveTextContent('no reading yet today at BAR Blk 12');
  expect(screen.queryByRole('listitem')).toBeNull();
  expect(screen.getByRole('link', { name: 'Log pressure' })).toBeVisible();
});
