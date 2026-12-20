import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import PaviaEquipmentHealthCard from '@/components/pavia-plant/PaviaEquipmentHealthCard';
import type { PaviaAssetHealth } from '@/lib/pavia-plant-ops';

const mmf = (n: number, lastEverDate: string | null) => ({
  unitName: `MMF ${n}` as 'MMF 1', runs: 0, totalBackwashM3: 0, lastBackwashDate: null, daysSinceBackwash: null,
  latestDeltaPsi: null, latestEndTurbidityNtu: null, latestClarity: null, lastEverDate,
});
const health = {
  mmfUnits: [mmf(1, '2026-12-20'), mmf(2, '2026-12-19'), mmf(3, '2026-11-30'), mmf(4, null)],
  bfHousings: Array.from({ length: 12 }, (_, i) => ({
    housing: `BF${i + 1}`, mmfGroup: 'MMF 1' as const, lastChangedDate: null, daysSinceChange: null,
    lastMode: 'unlogged' as const, swapCount: 0, lastEverDate: i === 0 ? '2026-12-19' : i === 1 ? '2026-12-15' : i === 2 ? '2026-12-10' : null,
  })),
  preMmfPumpCounts: { main: 1, spare: 0, both: 0, latest: 'main' }, distPumpCounts: { main: 1, spare: 0, both: 0, latest: 'main' },
} as unknown as PaviaAssetHealth;

it('marks MMFs against the 1-day limit and uses last-ever dates instead of "None in period"', () => {
  render(<PaviaEquipmentHealthCard assetHealth={health} today="2026-12-20" />);
  const card = (name: string) => screen.getByText(name).closest('.field-subpanel') as HTMLElement;
  expect(within(card('MMF 1')).getByText('OK')).toBeInTheDocument();
  expect(within(card('MMF 2')).getByText('Due today')).toBeInTheDocument();
  expect(within(card('MMF 3')).getByText('Overdue 19d')).toBeInTheDocument();
  expect(within(card('MMF 3')).getByText('2026-11-30')).toBeInTheDocument();
  expect(within(card('MMF 4')).getByText('No log')).toBeInTheDocument();
  expect(screen.queryByText(/None in period/)).toBeNull();
  expect(screen.getByText('2 of 4 overdue')).toBeInTheDocument();
});

it('marks bag filters against the 5-day limit', () => {
  render(<PaviaEquipmentHealthCard assetHealth={health} today="2026-12-20" />);
  const tile = (tag: string) => screen.getByText(tag).closest('.bf-housing-tile') as HTMLElement;
  expect(tile('BF1')).toHaveAttribute('title', expect.stringContaining('OK'));
  expect(tile('BF2')).toHaveAttribute('title', expect.stringContaining('Due today'));
  expect(tile('BF3')).toHaveAttribute('title', expect.stringContaining('Overdue 5d'));
  expect(tile('BF4')).toHaveAttribute('title', expect.stringContaining('No log'));
  expect(screen.getByText('10 of 12 overdue')).toBeInTheDocument();
});

it('shows Log buttons only when allowed and opens the right activity type', () => {
  const { rerender } = render(<PaviaEquipmentHealthCard assetHealth={health} today="2026-12-20" />);
  expect(screen.queryByRole('button', { name: /Log/ })).toBeNull();
  const onLog = vi.fn();
  rerender(<PaviaEquipmentHealthCard assetHealth={health} today="2026-12-20" onLog={onLog} />);
  fireEvent.click(screen.getByRole('button', { name: /Log backwash/ }));
  fireEvent.click(screen.getByRole('button', { name: /Log bag filter/ }));
  expect(onLog.mock.calls).toEqual([['backwash'], ['bag_filter_replacement']]);
});
