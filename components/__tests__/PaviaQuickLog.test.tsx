import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import PaviaPlantHeaderBar, { type PaviaPlantHeaderBarProps } from '@/components/pavia-plant/PaviaPlantHeaderBar';

function props(over: Partial<PaviaPlantHeaderBarProps> = {}): PaviaPlantHeaderBarProps {
  return {
    today: '2026-12-12',
    selectedMonth: '2026-12',
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    customRange: false,
    loading: false,
    schemaMissing: false,
    canLogReadings: true,
    canManageCosts: false,
    showQuickLog: true,
    isCockpitPage: true,
    onLogDailyMeters: vi.fn(),
    onOpenConfig: vi.fn(),
    onOpenRates: vi.fn(),
    onExportCsv: vi.fn(),
    onPrint: vi.fn(),
    onQuickLog: vi.fn(),
    onApplyMonth: vi.fn(),
    onSetCustomRange: vi.fn(),
    onSetFromDate: vi.fn(),
    onSetToDate: vi.fn(),
    ...over,
  } as PaviaPlantHeaderBarProps;
}

describe('Pavia quick-log actions', () => {
  it('keeps the four most-used logs one tap away and puts the rest behind one "+ Log activity" menu', async () => {
    const user = userEvent.setup();
    const onQuickLog = vi.fn();
    render(<PaviaPlantHeaderBar {...props({ onQuickLog })} />);

    const row = screen.getByText('Unified Daily Check-In (Pavia Plant)').parentElement as HTMLElement;
    for (const label of ['+ PAC / Polymer', '+ Chlorine', '+ MMF Backwash', '+ Water Sample']) {
      expect(within(row).getByRole('button', { name: label })).toBeInTheDocument();
    }
    for (const label of ['Transfer Stock', 'Desludging', '5 µm Bag Filter / Wash', 'Genset Fuel', 'Meter Repair']) {
      expect(within(row).queryByRole('button', { name: new RegExp(label) })).not.toBeInTheDocument();
    }

    await user.click(within(row).getByRole('button', { name: /Log another Pavia Plant activity/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Desludging' }));
    expect(onQuickLog).toHaveBeenCalledTimes(1);
    expect(onQuickLog.mock.calls[0][0]).toMatch(/deslud/i);
  });
});
