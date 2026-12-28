import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AreaReportModal from '@/components/reports/AreaReportModal';

const fetchBundleMock = vi.fn();
const printDocMock = vi.fn();

vi.mock('@/lib/supabase/client', () => ({ supabaseBrowser: () => ({}) }));
vi.mock('@/lib/area-report-api', () => ({
  fetchAreaReportBundle: (...args: unknown[]) => fetchBundleMock(...args),
}));
vi.mock('@/lib/print-document', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/print-document')>();
  return {
    ...actual,
    printDocument: (...args: unknown[]) => printDocMock(...args),
  };
});

function sampleBundle() {
  return {
    data: {
      activities: [
        ...Array.from({ length: 7 }, (_, i) => ({
          id: 'event-' + i, activity_date: '2026-12-15', activity_type: 'facility_outage',
          status: 'verified', site_or_well: 'Pavia Plant',
          completed_at: `2026-12-15T${String(8 + i).padStart(2, '0')}:00:00+08:00`,
          details: { outageEvent: i % 2 ? 'restoration' : 'shutdown', outageCause: 'other',
            outageCauseOther: 'Coupling replacement and alignment at the distribution pump ' + i },
        })),
        {
          id: 'pressure-1', activity_date: '2026-12-15', activity_type: 'pressure_monitoring',
          status: 'submitted', site_or_well: 'Far end, Blk 12',
          details: { pressureArea: 'BAR', pressurePointId: 'pt', pressurePsi: 0, minimumPsi: 5 },
        },
        {
          id: 'a1',
          activity_date: '2026-12-15',
          activity_type: 'pump_monitoring',
          status: 'verified',
          site_or_well: 'Pavia Plant',
          details: { rawTurbidityNtu: 12.0, productTurbidityNtu: 0.45, productTdsPpm: 380, chlorineResidual: 0.65 },
        },
        {
          id: 'a2',
          activity_date: '2026-12-15',
          activity_type: 'chemical_dosing',
          status: 'verified',
          site_or_well: 'Pavia Plant',
          details: { pacAmount: 10, pacUnit: 'kg' },
        },
      ],
      jobOrders: [],
      pmTasks: [{ id: 'pm1', locations: ['Pavia Plant'], scheduled_date: '2026-12-15', status: 'done' }],
      incidents: [],
    },
    catalog: [{ name: 'Pavia Plant', area_code: null, site_type: 'plant' }],
    readings: [
      {
        id: 'r14',
        reading_date: '2026-12-14',
        reading_time: '08:00:00',
        power_meter_kwh: 100,
        intake_raw_m3: 500,
        pre_mmf_m3: 480,
        post_bf_product_m3: 450,
        distribution_m3: 450,
        free_water_m3: 0,
      },
      {
        id: 'r15',
        reading_date: '2026-12-15',
        reading_time: '08:00:00',
        power_meter_kwh: 140,
        intake_raw_m3: 650,
        pre_mmf_m3: 620,
        post_bf_product_m3: 590,
        distribution_m3: 590,
        free_water_m3: 0,
      },
    ],
    priorReading: null,
    nextReading: null,
    plantConfig: { power_meter_multiplier: 1 },
    costRates: [
      {
        id: 'cr1',
        effective_date: '2026-12-01',
        power_rate_per_kwh: 10,
        power_meter_multiplier: 1,
        pac_cost_per_kg: 45,
        polymer_cost_per_kg: 200,
        chlorine_gran_cost_per_kg: 100,
        chlorine_liq_cost_per_l: 50,
        bag_filter_5um_cost_per_pc: 150,
        diesel_cost_per_l: 60,
      },
    ],
    inventoryUnitCosts: new Map(),
    error: null,
  };
}

describe('AreaReportModal', () => {
  beforeEach(() => {
    fetchBundleMock.mockReset();
    printDocMock.mockReset();
    fetchBundleMock.mockResolvedValue(sampleBundle());
  });
  afterEach(() => cleanup());

  it('configures areas, period & production cost, renders PDF preview sheet, and calls printDocument', async () => {
    const user = userEvent.setup();
    render(
      <AreaReportModal
        open
        onClose={vi.fn()}
        orgId="org-1"
        orgName="BP Waterworks, Inc."
        userName="Kevin Vilbar"
        today="2026-12-16"
      />,
    );

    expect(screen.getByText('Areas (1 selected)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'BAR' }));
    expect(screen.getByText('Areas (2 selected)')).toBeInTheDocument();

    // Switch to Custom Range and pick custom dates
    await user.click(screen.getByRole('tab', { name: 'Custom Range' }));
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-12-14' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-12-16' } });

    await user.click(screen.getByRole('button', { name: 'Generate PDF Report' }));

    await waitFor(() => expect(fetchBundleMock).toHaveBeenCalledTimes(1));
    expect(fetchBundleMock.mock.calls[0][1]).toMatchObject({
      orgId: 'org-1',
      includePavia: true,
      includeCosts: true,
    });

    // Executive print preview sheet appears with Combined + Pavia Ops + Production Cost + WQ
    expect(await screen.findByRole('heading', { name: /Area Report — Pavia Plant, BAR/i })).toBeInTheDocument();
    expect(screen.getByText(/BAR.*Far end, Blk 12/)).toBeInTheDocument();
    expect(screen.getAllByText(/1 of 1 below minimum.*Lowest 0 PSI/)).toHaveLength(2);
    const last = screen.getAllByText(/Coupling replacement and alignment at the distribution pump 6/)[0];
    expect(last.closest('table')).toHaveClass('ar-events');
    expect(last.closest('.ar-two-col')).toBeNull();
    expect(last).not.toHaveClass('num');
    // Printed once (under its area, not again in the combined summary), with its time and open state.
    expect(screen.getAllByText(/at the distribution pump 6/)).toHaveLength(1);
    expect(last.closest('tr')).toHaveTextContent('2:00 PM');
    expect(last.closest('tr')).toHaveTextContent('ShutdownNot restored');
    expect(screen.getByText('Pavia Plant operations')).toBeInTheDocument();
    expect(screen.getByLabelText('Pavia Plant production cost summary')).toBeInTheDocument();
    expect(screen.getAllByText('Water Quality Summary').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('₱450.00')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Print / Save PDF' }));
    expect(printDocMock).toHaveBeenCalledWith(
      expect.objectContaining({
        preset: 'a4-portrait',
        sheetMode: true,
      }),
    );

    // Can go back and disable Production Cost (₱)
    await user.click(screen.getByRole('button', { name: 'Change options' }));
    await user.click(screen.getByRole('checkbox', { name: /Include Production Cost/i }));
    await user.click(screen.getByRole('button', { name: 'Generate PDF Report' }));
    expect(await screen.findByText('Costs: Hidden')).toBeInTheDocument();
    expect(screen.queryByLabelText('Pavia Plant production cost summary')).not.toBeInTheDocument();
  });

  it('renders presentation-style charts in the PDF preview and lets the user hide them', async () => {
    const user = userEvent.setup();
    render(
      <AreaReportModal open onClose={vi.fn()} orgId="org-1" orgName="BP Waterworks, Inc." userName="Kevin Vilbar" today="2026-12-16" />,
    );
    await user.click(screen.getByRole('button', { name: 'Generate PDF Report' }));
    await screen.findByRole('heading', { name: /Area Report — Pavia Plant/i });

    expect(screen.getByLabelText('Headline numbers')).toBeInTheDocument();
    expect(screen.getAllByText('Visual summary').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Pavia Plant production & water balance')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Daily water chart/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Production cost split/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Plant recovery/i })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /Treated \/ site turbidity/i }).length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: /Charts: On/i }));
    expect(screen.getByRole('button', { name: /Charts: Off/i })).toBeInTheDocument();
    expect(screen.queryByLabelText('Headline numbers')).not.toBeInTheDocument();
    expect(screen.queryByText('Pavia Plant production & water balance')).not.toBeInTheDocument();
    // The data tables stay when charts are hidden
    expect(screen.getByText('Pavia Plant operations')).toBeInTheDocument();
  });

  it('treats raw water turbidity as informational (no PNSDW over-limit badge)', async () => {
    const user = userEvent.setup();
    render(
      <AreaReportModal open onClose={vi.fn()} orgId="org-1" orgName="BP Waterworks, Inc." userName="Kevin Vilbar" today="2026-12-16" />,
    );
    await user.click(screen.getByRole('button', { name: 'Generate PDF Report' }));
    await screen.findByRole('heading', { name: /Area Report — Pavia Plant/i });

    expect(screen.getByText(/Raw water · not a compliance point/i)).toBeInTheDocument();
    // Only the treated/site track carries the PNSDW limit legend
    expect(screen.getAllByText(/PNSDW limit 5 NTU/i)).toHaveLength(1);
  });

  it('falls back to daily water production with fallback indicator and smart efficiency rings when delivered & intake are 0', async () => {
    const user = userEvent.setup();
    const base = sampleBundle();
    base.readings = [
      { ...base.readings[0], intake_raw_m3: 0, distribution_m3: 0, free_water_m3: 0, post_bf_product_m3: 1000, power_meter_kwh: 100 },
      { ...base.readings[1], intake_raw_m3: 0, distribution_m3: 0, free_water_m3: 1, post_bf_product_m3: 1200, power_meter_kwh: 180 },
    ];
    fetchBundleMock.mockResolvedValue(base);

    render(
      <AreaReportModal open onClose={vi.fn()} orgId="org-1" orgName="BP Waterworks, Inc." userName="Kevin Vilbar" today="2026-12-16" />,
    );
    await user.click(screen.getByRole('button', { name: 'Generate PDF Report' }));
    await screen.findByText('Daily water produced');

    expect(screen.getByText(/Production fallback · delivered meter unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Backwash water/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Specific energy/i })).toBeInTheDocument();
  });

  it('tidies empty meters: omits unread raw/distribution bars and notes them instead of drawing 0 bars', async () => {
    const user = userEvent.setup();
    const base = sampleBundle();
    base.readings = [
      { ...base.readings[0], intake_raw_m3: 0, distribution_m3: 0, free_water_m3: 0, post_bf_product_m3: 1000, power_meter_kwh: 100 },
      { ...base.readings[1], intake_raw_m3: 0, distribution_m3: 0, free_water_m3: 0, post_bf_product_m3: 1200, power_meter_kwh: 180 },
    ];
    fetchBundleMock.mockResolvedValue(base);
    render(
      <AreaReportModal open onClose={vi.fn()} orgId="org-1" orgName="BP Waterworks, Inc." userName="Kevin Vilbar" today="2026-12-16" />,
    );
    await user.click(screen.getByRole('button', { name: 'Generate PDF Report' }));
    await screen.findByText('Daily water produced');

    expect(screen.getByText(/No raw intake and distribution meter readings in this period/i)).toBeInTheDocument();
    expect(screen.getByText(/No readings in either period: Raw water intake, Distributed/i)).toBeInTheDocument();
    expect(screen.queryByText('Raw (m³)')).not.toBeInTheDocument();
  });

  it('requires at least one area to be selected before generating', async () => {
    const user = userEvent.setup();
    render(
      <AreaReportModal
        open
        onClose={vi.fn()}
        orgId="org-1"
        orgName="BP Waterworks, Inc."
        userName="Kevin Vilbar"
        today="2026-12-16"
      />,
    );
    await user.click(screen.getByRole('button', { name: 'None' }));
    expect(screen.getByRole('button', { name: 'Generate PDF Report' })).toBeDisabled();
  });
});
