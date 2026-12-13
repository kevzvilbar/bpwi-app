import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import PaviaPlantDailyLogSection, {
  type PaviaPlantDailyLogSectionProps,
} from '@/components/pavia-plant/PaviaPlantDailyLogSection';

function day(over: Record<string, unknown> = {}) {
  return {
    date: '2026-12-05',
    reading: { id: 'r1', verified_by: null, meter_photo_urls: ['a', 'b'] },
    powerKwh: 384,
    intakeRawM3: 0,
    preMmfM3: 1132,
    belcyCommercialM3: null,
    distributionM3: null,
    freeWaterM3: 0,
    customMeterDeltas: {},
    backwashM3: 59,
    pacKg: 15,
    polymerKg: 0,
    chlorineGranKg: 9,
    chlorineLiqL: 0,
    newBagFilters: 0,
    washedBagFilters: 0,
    gensetDieselL: 0,
    totalChemCostPhp: 2306.55,
    powerCostPhp: 5794.56,
    gensetDieselCostPhp: 0,
    productionCostPhp: 8101.11,
    newBagFilterCostPhp: 0,
    costPerDistM3: null,
    costPerDeliveredM3: null,
    costPerProducedM3: null,
    producedM3: null,
    producedBasis: null,
    producedIsDerived: false,
    backwashUnmeteredRuns: 0,
    backwashEstimatedRuns: 0,
    meterWindow: 'complete',
    meterWindowEndDate: null,
    meterSpanDays: 1,
    meterFlags: [],
    ...over,
  };
}

function setup(over: Partial<PaviaPlantDailyLogSectionProps> = {}) {
  const props: PaviaPlantDailyLogSectionProps = {
    visibleRows: [
      day(),
      day({ date: '2026-12-04', reading: { id: 'r2', verified_by: 'u1', meter_photo_urls: [] } }),
      day({ date: '2026-12-03', reading: null }),
    ] as unknown as PaviaPlantDailyLogSectionProps['visibleRows'],
    plantConfig: null,
    loading: false,
    canLogReadings: true,
    canManageCosts: true,
    verifyingId: null,
    onOpenReadingModal: vi.fn(),
    onVerifyReading: vi.fn(),
    ...over,
  };
  render(<PaviaPlantDailyLogSection {...props} />);
  return props;
}

describe('PaviaPlantDailyLogSection desktop table', () => {
  it('shows friendly dates with the ISO date kept for machines and tooltips', () => {
    setup();
    const table = screen.getByRole('table');
    const time = within(table).getByText('Sat, 5 Dec');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('datetime', '2026-12-05');
    expect(within(table).queryByText('2026-12-05')).toBeNull();
  });

  it('starts on the Water group and switches the visible column group', async () => {
    const user = userEvent.setup();
    setup();
    const table = screen.getByRole('table');
    expect(table).toHaveAttribute('data-show', 'water');
    expect(screen.getByRole('tab', { name: 'Water' })).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('tab', { name: 'Costs' }));
    expect(table).toHaveAttribute('data-show', 'cost');
    await user.click(screen.getByRole('tab', { name: 'All' }));
    expect(table).toHaveAttribute('data-show', 'all');
  });

  it('hides the Costs group when the user cannot manage costs', () => {
    setup({ canManageCosts: false });
    expect(screen.queryByRole('tab', { name: 'Costs' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Production/ })).toBeNull();
  });

  it('labels bag filter cost as "Bag filt" and places it before "Production" in Costs columns', () => {
    setup();
    const costHeaders = screen
      .getAllByRole('columnheader')
      .filter((th) => th.getAttribute('data-col-group') === 'cost')
      .map((th) => th.querySelector('.th-name')?.textContent);
    expect(costHeaders).toEqual([
      'Chemicals',
      'Power',
      'Diesel',
      'Bag filt',
      'Production',
      'Per m³ dist.',
      'Per m³ total',
      'Per m³ prod.',
    ]);
    expect(screen.queryByRole('columnheader', { name: /incl\. bags/i })).toBeNull();
  });

  it('splits combined cells into separate columns with a unit line', () => {
    setup();
    for (const name of ['PAC', 'Polymer', 'Cl₂ granular', 'Cl₂ liquid', 'Bags new', 'Bags washed']) {
      expect(screen.getByRole('columnheader', { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(screen.queryByRole('columnheader', { name: /PAC \/ Poly/i })).toBeNull();
  });

  it('marks missing readings as "No reading" and keeps real zeros as 0', () => {
    setup();
    const row = within(screen.getByRole('table')).getByText('Sat, 5 Dec').closest('tr')!;
    expect(within(row).getAllByText('No reading').length).toBeGreaterThan(0);
    expect(within(row).getAllByText('0').length).toBeGreaterThan(0);
  });

  it('keeps one-line actions: Verify only for unverified logs, Edit as an icon button', async () => {
    const user = userEvent.setup();
    const props = setup();
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    const latest = rows.find((r) => within(r).queryByText('Sat, 5 Dec'))!;
    const verified = rows.find((r) => within(r).queryByText('Fri, 4 Dec'))!;
    expect(within(latest).getByRole('button', { name: 'Verify' })).toBeInTheDocument();
    expect(within(verified).queryByRole('button', { name: 'Verify' })).toBeNull();
    await user.click(within(latest).getByRole('button', { name: 'Edit readings for Sat, 5 Dec' }));
    expect(props.onOpenReadingModal).toHaveBeenCalledWith('2026-12-05');
    await user.click(within(latest).getByRole('button', { name: 'Verify' }));
    expect(props.onVerifyReading).toHaveBeenCalledTimes(1);
  });

  it('offers Log for a day without a reading', async () => {
    const user = userEvent.setup();
    const props = setup();
    const missingRow = within(screen.getByRole('table')).getAllByRole('row').find((r) => within(r).queryByText('Thu, 3 Dec'))!;
    await user.click(within(missingRow).getByRole('button', { name: 'Log' }));
    expect(props.onOpenReadingModal).toHaveBeenCalledWith('2026-12-03');
  });

  it('shows a No reading badge instead of Log when the user cannot log readings', () => {
    setup({ canLogReadings: false });
    const missingRow = within(screen.getByRole('table')).getAllByRole('row').find((r) => within(r).queryByText('Thu, 3 Dec'))!;
    expect(within(missingRow).queryByRole('button', { name: 'Log' })).toBeNull();
    const statusCell = missingRow.querySelector('td.pavia-log-status-col') as HTMLElement;
    expect(within(statusCell).getByText('No reading')).toBeInTheDocument();
  });
});

describe('PaviaPlantDailyLogSection operating-day rows', () => {
  it('marks a calculated Produced value with an asterisk and explains it in a footnote', () => {
    setup({
      operatingDayAlignment: true,
      visibleRows: [
        day({ producedM3: 574.4, producedBasis: 'pre_mmf_less_backwash', producedIsDerived: true, costPerProducedM3: 14.1, backwashUnmeteredRuns: 1 }),
      ] as unknown as PaviaPlantDailyLogSectionProps['visibleRows'],
    });
    const table = screen.getByRole('table');
    expect(within(table).getAllByLabelText('calculated value').length).toBeGreaterThan(0);
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('Pre-MMF − MMF backwash');
    expect(note).toHaveTextContent('never saved to the Distribution field');
    expect(note).toHaveTextContent('no recorded volume');
  });

  it('shows no asterisk or footnote when Produced comes from the Post-BF meter', () => {
    setup({
      visibleRows: [
        day({ producedM3: 580, producedBasis: 'post_bf', producedIsDerived: false }),
      ] as unknown as PaviaPlantDailyLogSectionProps['visibleRows'],
    });
    expect(screen.queryByLabelText('calculated value')).toBeNull();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('shows a pending chip for a day still waiting on tomorrow\'s reading, and meter flags with their reason', () => {
    setup({
      operatingDayAlignment: true,
      visibleRows: [
        day({ date: '2026-12-11', meterWindow: 'pending' }),
        day({
          date: '2026-12-10',
          meterFlags: [{ meter: 'distribution_m3', kind: 'stuck', detail: 'Distribution did not move while Pre-MMF recorded 600 m³.' }],
        }),
      ] as unknown as PaviaPlantDailyLogSectionProps['visibleRows'],
    });
    const table = screen.getByRole('table');
    expect(within(table).getByText('Pending next reading')).toBeInTheDocument();
    const flag = within(table).getByText('Meter stuck?');
    expect(flag).toHaveAttribute('title', expect.stringContaining('Distribution did not move'));
    expect(screen.getByText(/Today stays pending until tomorrow's reading/)).toBeInTheDocument();
  });

  it('makes Meter stuck? a one-tap confirm button for Heads/Admins and a read-only badge for operators', async () => {
    const user = userEvent.setup();
    const onConfirmFlag = vi.fn();
    const flaggedRow = day({
      date: '2026-12-10',
      meterFlags: [{ meter: 'distribution_m3', kind: 'stuck', detail: 'Distribution did not move while Pre-MMF recorded 600 m³.' }],
    });

    const { unmount } = render(
      <PaviaPlantDailyLogSection
        visibleRows={[flaggedRow] as unknown as PaviaPlantDailyLogSectionProps['visibleRows']}
        loading={false}
        canLogReadings={true}
        canManageCosts={true}
        canConfirmRemarks={true}
        verifyingId={null}
        onOpenReadingModal={vi.fn()}
        onVerifyReading={vi.fn()}
        onConfirmFlag={onConfirmFlag}
      />,
    );
    const table = screen.getByRole('table');
    const btn = within(table).getByRole('button', { name: 'Meter stuck?' });
    await user.click(btn);
    expect(onConfirmFlag).toHaveBeenCalledWith(
      expect.objectContaining({ meter: 'distribution_m3', kind: 'stuck' }),
      '2026-12-10',
    );
    unmount();

    render(
      <PaviaPlantDailyLogSection
        visibleRows={[flaggedRow] as unknown as PaviaPlantDailyLogSectionProps['visibleRows']}
        loading={false}
        canLogReadings={true}
        canManageCosts={false}
        canConfirmRemarks={false}
        verifyingId={null}
        onOpenReadingModal={vi.fn()}
        onVerifyReading={vi.fn()}
      />,
    );
    const opTable = screen.getByRole('table');
    expect(within(opTable).queryByRole('button', { name: 'Meter stuck?' })).toBeNull();
    expect(within(opTable).getByText('Meter stuck?')).toBeInTheDocument();
  });

  it('carries open confirmed remarks forward to later days and offers Log repair for Stuck/Damaged only', async () => {
    const user = userEvent.setup();
    const onLogMeterRepair = vi.fn();
    setup({
      canConfirmRemarks: true,
      canLogRepair: true,
      onLogMeterRepair,
      onInspectRemark: vi.fn(),
      visibleRows: [
        day({ date: '2026-12-11' }),
        day({ date: '2026-12-10' }),
        day({ date: '2026-12-09' }),
      ] as unknown as PaviaPlantDailyLogSectionProps['visibleRows'],
      remarks: [
        {
          id: 'rem-stuck',
          organization_id: 'org-1',
          meter_key: 'distribution_m3',
          remark_date: '2026-12-10',
          status: 'stuck',
          note: 'Register frozen',
          confirmed_by: 'u-head',
          confirmed_at: '2026-12-10T09:00:00Z',
          resolved_at: null,
          resolved_by: null,
          resolved_via: null,
          resolved_activity_id: null,
          resolved_reading_id: null,
          resolution_note: null,
          created_at: '2026-12-10T09:00:00Z',
          updated_at: '2026-12-10T09:00:00Z',
        },
        {
          id: 'rem-noflow',
          organization_id: 'org-1',
          meter_key: 'intake_raw_m3',
          remark_date: '2026-12-10',
          status: 'no_flow',
          note: 'Line isolated',
          confirmed_by: 'u-head',
          confirmed_at: '2026-12-10T09:00:00Z',
          resolved_at: null,
          resolved_by: null,
          resolved_via: null,
          resolved_activity_id: null,
          resolved_reading_id: null,
          resolution_note: null,
          created_at: '2026-12-10T09:00:00Z',
          updated_at: '2026-12-10T09:00:00Z',
        },
      ],
    });
    // Each open remark is listed once, with one repair action for Stuck only (not for No flow)
    const strip = screen.getByRole('region', { name: 'Open meter remarks' });
    expect(within(strip).getByText('Distribution')).toBeInTheDocument();
    expect(within(strip).getByText('Stuck')).toBeInTheDocument();
    expect(within(strip).getByText('Intake')).toBeInTheDocument();
    expect(within(strip).getByText('No flow')).toBeInTheDocument();
    expect(within(strip).getAllByRole('button', { name: /^Log repair/ })).toHaveLength(1);
    await user.click(within(strip).getByRole('button', { name: 'Log repair for Distribution' }));
    expect(onLogMeterRepair).toHaveBeenCalledWith('distribution_m3');

    // Rows carry a mark on the affected cells from 10 Dec onwards, and no per-row buttons
    const table = screen.getByRole('table');
    const rows = within(table).getAllByRole('row');
    const dec11 = rows.find((r) => within(r).queryByText('Fri, 11 Dec'))!;
    const dec09 = rows.find((r) => within(r).queryByText('Wed, 9 Dec'))!;
    expect(within(dec11).getByText('Distribution: Stuck since Thu, 10 Dec')).toBeInTheDocument();
    expect(within(dec09).queryByText(/Distribution: Stuck/)).toBeNull();
    expect(within(table).queryByRole('button', { name: /^Log repair/ })).toBeNull();
  });
});
