import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ActivitiesPaviaPlantTab from '@/components/ActivitiesPaviaPlantTab';
import type {
  PaviaCostRateRow,
  PaviaDailyReadingRow,
  PaviaPlantActivityRow,
  PaviaPlantConfigRow,
} from '@/lib/pavia-plant-ops';

const queriedTables: string[] = [];
const selectedColsByTable: Array<{ table: string; cols: string }> = [];
let forceUpsertNetworkError = false;
let customConfigOverride: Partial<PaviaPlantConfigRow> | null = null;
let customReadingOverride: Partial<PaviaDailyReadingRow> | null = null;

const enqueueOfflineMutationMock = vi.fn(async (_arg: unknown) => ({ queueId: 'q-pavia-mock' }));

vi.mock('@/lib/offline-queue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/offline-queue')>();
  return {
    ...actual,
    enqueueOfflineMutation: (...args: Parameters<typeof actual.enqueueOfflineMutation>) =>
      enqueueOfflineMutationMock(...(args as [never])),
  };
});

const READINGS: PaviaDailyReadingRow[] = [
  {
    id: 'rd-nov30',
    reading_date: '2026-11-30',
    reading_time: '08:00',
    power_meter_kwh: 100,
    intake_raw_m3: 1000,
    pre_mmf_m3: 900,
    post_bf_product_m3: 800,
    distribution_m3: 700,
    free_water_m3: 50,
    verified_by: 'u-mgr',
    verified_at: '2026-11-30T10:00:00Z',
  },
  {
    id: 'rd-dec01',
    reading_date: '2026-12-01',
    reading_time: '08:00',
    power_meter_kwh: 120,
    intake_raw_m3: 1500,
    pre_mmf_m3: 1380,
    post_bf_product_m3: 1255,
    distribution_m3: 1120,
    free_water_m3: 70,
    active_pumps: { preMmfBooster: 'main', distBooster: 'spare' },
    clarifier_desludging: { clarifier1Runs: 1, clarifier2Runs: 0 },
    verified_by: null,
    verified_at: null,
  },
];

// Rows are dated by operating day: the 12-01 row closes on the 12-02 morning reading. These meter values keep
// the 12-01 deltas equal to what the 11-30 -> 12-01 window used to show (power +20, intake +500, Pre-MMF +480, ...).
const NEXT_READING: PaviaDailyReadingRow = {
  ...READINGS[1],
  id: 'rd-dec02',
  reading_date: '2026-12-02',
  power_meter_kwh: 140,
  intake_raw_m3: 2000,
  pre_mmf_m3: 1860,
  post_bf_product_m3: 1710,
  distribution_m3: 1540,
  free_water_m3: 90,
  active_pumps: null,
  clarifier_desludging: null,
};

const ACTIVITIES: PaviaPlantActivityRow[] = [
  {
    id: 'act-chem',
    activity_date: '2026-12-01',
    activity_type: 'chemical_dosing',
    status: 'verified',
    site_or_well: 'Pavia Plant',
    details: { pacAmount: 1, pacUnit: 'sacks', pacKg: 25, polymerAmount: 2, polymerUnit: 'kg', polymerKg: 2 },
    is_sample: false,
  },
  {
    id: 'act-bf',
    activity_date: '2026-12-01',
    activity_type: 'bag_filter_replacement',
    status: 'verified',
    site_or_well: 'Pavia Plant',
    details: { micronRating: '5', newCount: 2, washedCount: 4, housings: ['BF1', 'BF2'] },
    is_sample: false,
  },
  {
    id: 'act-run', activity_type: 'genset_monitoring', activity_date: '2026-12-01', status: 'verified',
    site_or_well: 'Pavia Plant', is_sample:false,
    details: {gensetUnitFuelType:'Diesel',gensetFuelUnit:'L',gensetInitialFuel:30,gensetFinalFuel:20},
  },
  {
    id: 'act-diesel',
    activity_date: '2026-12-01',
    activity_type: 'genset_fuel_refill',
    status: 'verified',
    site_or_well: 'Pavia Plant',
    details: { fuelType: 'Diesel', litersAdded: 10 },
    is_sample: false,
  },
  {
    id: 'act-desludge',
    activity_date: '2026-12-02',
    activity_type: 'desludging',
    status: 'submitted',
    site_or_well: 'Pavia Plant',
    details: {
      units: ['Pavia Plant Floc Tank 1', 'Pavia Plant Floc Tank 2', 'Pavia Plant Clarifier 2'],
      runsCount: 2,
    },
    is_sample: false,
  },
];

const CONFIG: PaviaPlantConfigRow = {
  id: 'cfg-1',
  organization_id: 'org-1',
  power_meter_multiplier: 10,
  target_reading_time: '08:00:00',
  min_recovery_pct: 75,
  max_specific_energy_kwh_m3: 1.0,
  max_product_turbidity_ntu: 1.0,
  max_clarifier_loss_pct: 15,
  max_pac_dose_mg_l: 60,
};

const RATES: PaviaCostRateRow[] = [
  {
    id: 'rt-1',
    effective_date: '2026-12-01',
    power_rate_per_kwh: 10,
    power_meter_multiplier: 10,
    pac_cost_per_kg: 40,
    polymer_cost_per_kg: 200,
    chlorine_gran_cost_per_kg: 150,
    chlorine_liq_cost_per_l: null,
    bag_filter_5um_cost_per_pc: 300,
    diesel_cost_per_l: 60,
  },
];

const ITEMS = [
  { id: 'item-bf', code: 'BAG_FILTER_5UM', name: 'Bag Filter 5um', unit: 'pcs', low_stock_threshold: 10, unit_cost: 300 },
  { id: 'item-pac', code: 'PAC', name: 'PAC', unit: 'kg', low_stock_threshold: 100, unit_cost: 40 },
];

const BALANCES = [
  { site_name: 'Pavia Plant', site_key: 'pavia plant', item_id: 'item-pac', balance: 50 },
  { site_name: 'Pavia Plant', site_key: 'pavia plant', item_id: 'item-bf', balance: 4 },
];

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    rpc: async (fn: string) => {
      if (fn === 'get_consumable_site_balances') return { data: BALANCES, error: null };
      return { data: [], error: null };
    },
    from: (table: string) => {
      queriedTables.push(table);
      if (table === 'pavia_plant_daily_readings') {
        const makeRangeOrBaseline = (isBaseline: boolean) => ({
          order: () =>
            isBaseline
              ? { limit: async () => ({ data: [READINGS[0]], error: null }) }
              : Promise.resolve({
                  data: [customReadingOverride ? { ...READINGS[1], ...customReadingOverride } : READINGS[1]],
                  error: null,
                }),
        });
        return {
          select: () => ({
            gte: () => ({ lte: () => makeRangeOrBaseline(false) }),
            lt: () => makeRangeOrBaseline(true),
            gt: () => ({ order: () => ({ limit: async () => ({ data: [NEXT_READING], error: null }) }) }),
          }),
          upsert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => {
                if (forceUpsertNetworkError) {
                  return { data: null, error: { message: 'Failed to fetch' } };
                }
                return {
                  data: { id: 'rd-new', verified_by: null, verified_at: null, ...payload },
                  error: null,
                };
              },
            }),
          }),
        };
      }
      if (table === 'daily_activities') {
        const chain = {
          eq: () => chain,
          in: () => chain,
          gte: () => chain,
          lte: () => chain,
          order: () => chain,
          range: async () => ({ data: ACTIVITIES, error: null }),
        };
        return { select: () => chain };
      }
      if (table === 'pavia_plant_config') {
        return {
          select: () => ({
            limit: async () => ({
              data: [customConfigOverride ? { ...CONFIG, ...customConfigOverride } : CONFIG],
              error: null,
            }),
          }),
        };
      }
      if (table === 'pavia_plant_cost_rates') {
        return {
          select: () => ({
            order: async () => ({ data: RATES, error: null }),
          }),
        };
      }
      if (table === 'consumable_items') {
        return {
          select: (cols: string) => {
            selectedColsByTable.push({ table, cols });
            return {
              eq: async () => ({ data: ITEMS, error: null }),
            };
          },
        };
      }
      if (table === 'pavia_meter_remarks') {
        const orderChain = {
          order: () => orderChain,
          limit: async () => ({ data: [], error: null }),
        };
        return {
          select: () => orderChain,
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => ({
                data: {
                  id: 'rem-new',
                  confirmed_at: '2026-12-03T09:00:00Z',
                  resolved_at: null,
                  resolved_by: null,
                  resolved_via: null,
                  resolved_activity_id: null,
                  resolved_reading_id: null,
                  resolution_note: null,
                  created_at: '2026-12-03T09:00:00Z',
                  updated_at: '2026-12-03T09:00:00Z',
                  ...payload,
                },
                error: null,
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: () => ({
              select: () => ({
                single: async () => ({ data: { id: 'rem-new', ...payload }, error: null }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

describe('ActivitiesPaviaPlantTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queriedTables.length = 0;
    selectedColsByTable.length = 0;
    forceUpsertNetworkError = false;
    customConfigOverride = null;
    customReadingOverride = null;
  });

  it('shows production cost (Chem + Grid Power + Genset Diesel + New Bags), washed bags at ₱0, and the Plant settings menu for Heads/Admin', async () => {
    const user = userEvent.setup();
    render(
      <ActivitiesPaviaPlantTab
        anchorDate="2026-12-03"
        today="2026-12-03"
        orgId="org-1"
        orgName="BP Waterworks, Inc."
        userId="u-mgr"
        operatorId={null}
        canLogReadings={true}
        canManageCosts={true}
      />,
    );

    // Heads/Admins open on the status view; cost cards live on the Analysis tab.
    await waitFor(() => {
      expect(screen.getByText('Clarifier / Settling Loss')).toBeInTheDocument();
    });
    expect(screen.queryByText('Production Cost Summary (Heads & Admin Only)')).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Analysis' }));
    expect(await screen.findByText('Production Cost Summary (Heads & Admin Only)')).toBeInTheDocument();
    expect(screen.queryByText('Clarifier / Settling Loss')).not.toBeInTheDocument();

    // Config, rates and the pump monitor sit behind one "Plant settings" menu, not separate header buttons.
    expect(screen.queryByRole('button', { name: /Cost & Tariff Rates/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Plant settings and monitors/i }));
    expect(await screen.findByRole('menuitem', { name: 'Plant configuration' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Cost & tariff rates' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    // 1000 PAC + 400 Poly + 2000 Grid Power + 600 Diesel (10 L * ₱60) + 600 New Bags = ₱4,600.00
    expect(screen.getAllByText('₱4,600.00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₱600.00').length).toBeGreaterThan(0); // 2 new bags * 300; 4 washed = ₱0
    expect(screen.getByText(/4 washed @ ₱0/i)).toBeInTheDocument();
    expect(screen.getByText(/Included in Production Cost/i)).toBeInTheDocument();
    expect(screen.getByText('₱10.95 / m³')).toBeInTheDocument(); // 4600 / 420 dist m3
    // One definition of production cost: no separate all-in card.
    expect(screen.queryByText(/All-In/i)).not.toBeInTheDocument();
  });

  it('shows multiplied kWh from pavia_plant_config, Stock Runway, and PFD Asset Health Board to operators with ZERO ₱ values or cost queries, and queues offline readings', async () => {
    const user = userEvent.setup();
    render(
      <ActivitiesPaviaPlantTab
        anchorDate="2026-12-03"
        today="2026-12-03"
        orgId="org-1"
        orgName="BP Waterworks, Inc."
        userId="u-op"
        operatorId="op-1"
        canLogReadings={true}
        canManageCosts={false}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Clarifier / Settling Loss')).toBeInTheDocument();
    });

    // Multiplied power (20 raw * 10 multiplier from pavia_plant_config = 200 kWh) & Asset Health & Runway visible to operators
    expect(screen.getAllByText(/500.*m³/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/200.*kWh/).length).toBeGreaterThan(0);
    expect(screen.getByText(/2 new · 4 washed/i)).toBeInTheDocument();
    expect(screen.getByText(/Pavia Plant Stock Runway/i)).toBeInTheDocument();
    const pfd = screen.getByRole('region', { name: 'Pavia Plant Process Flow Diagram' });
    expect(within(pfd).getByText('Floc Tank 1')).toBeInTheDocument();
    expect(within(pfd).getByText('Clarifier 1')).toBeInTheDocument();
    expect(within(pfd).getByText('MMF 1 · BF1–BF3')).toBeInTheDocument();
    expect(within(pfd).getByText('Product Tank 4')).toBeInTheDocument();
    expect(screen.getByText('BF1')).toBeInTheDocument();
    expect(screen.getByText('MMF 1')).toBeInTheDocument();
    // Data already shown on the PFD / KPI cards is not repeated in separate tiles
    expect(screen.queryByText(/Process Water Balance/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Product Tanks 1–4 Levels')).not.toBeInTheDocument();
    expect(screen.queryByText(/Clarifiers 1 & 2 Desludging/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Booster & Spare Pump Alternation/i)).toBeInTheDocument();

    // Zero cost visibility or rate-table/unit_cost fetches for operators
    expect(queriedTables).not.toContain('pavia_plant_cost_rates');
    const itemSelectCols = selectedColsByTable.find((x) => x.table === 'consumable_items')?.cols ?? '';
    expect(itemSelectCols).not.toContain('unit_cost');
    expect(screen.queryByRole('button', { name: /Cost & Tariff Rates/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Plant settings/i })).not.toBeInTheDocument();
    // Operators get no Analysis tab, and today's log comes before the KPI grid.
    expect(screen.queryByRole('tab', { name: 'Analysis' })).not.toBeInTheDocument();
    const logHeading = screen.getByText(/Daily Operations & Meter Log/i);
    const kpi = screen.getByText('Clarifier / Settling Loss');
    expect(logHeading.compareDocumentPosition(kpi) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/Production Cost Summary/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/₱/)).not.toBeInTheDocument();

    // Operator can open + Log Daily Meters, see previous reading + delta, and queue offline when network fails
    forceUpsertNetworkError = true;
    await user.click(screen.getByRole('button', { name: '+ Log Daily Meters' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Prev: 120 kWh')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Power Meter Reading'), '145');
    expect(within(dialog).getByText('+25 kWh')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Intake Raw Water Meter'), '1900');
    await user.type(within(dialog).getByLabelText('After Settling / Pre-MMF Water Meter'), '1750');
    await user.type(within(dialog).getByLabelText('Distribution Water Meter'), '1500');
    await user.type(within(dialog).getByLabelText('Free Community Water Meter'), '85');

    await user.click(within(dialog).getByRole('button', { name: 'Save Daily Reading' }));
    await waitFor(() => {
      expect(enqueueOfflineMutationMock).toHaveBeenCalledTimes(1);
    });
    expect(enqueueOfflineMutationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'pavia_daily_reading',
        ownerUserId: 'u-op',
      }),
    );
    expect(await screen.findByText(/Offline — queued Pavia Plant meter reading/i)).toBeInTheDocument();
  });

  const baseProps = {
    anchorDate: '2026-12-03',
    today: '2026-12-03',
    orgId: 'org-1',
    orgName: 'BP Waterworks, Inc.',
    userId: 'u-op',
    operatorId: 'op-1',
    canLogReadings: true,
    canManageCosts: false,
  } as const;

  it('renders a single page title: h1 + back link on the cockpit page', async () => {
    render(<ActivitiesPaviaPlantTab {...baseProps} isCockpitPage />);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Pavia Plant — Ops/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Activities Monitor/i })).toHaveAttribute('href', '/activities');
    expect(screen.queryByRole('link', { name: /Open Full Cockpit/i })).not.toBeInTheDocument();
  });

  it('demotes the title to h2 and links to the cockpit when embedded in the Activities Monitor', async () => {
    render(<ActivitiesPaviaPlantTab {...baseProps} />);

    expect(
      await screen.findByRole('heading', { level: 2, name: /Pavia Plant — Ops/i }),
    ).toBeInTheDocument();
    expect(screen.queryAllByRole('heading', { level: 1 })).toHaveLength(0);
    expect(screen.getByRole('link', { name: /Open Full Cockpit/i })).toHaveAttribute('href', '/pavia-plant');
    expect(screen.queryByRole('link', { name: /Activities Monitor/i })).not.toBeInTheDocument();
  });

  it('offers one Log Daily Meters button instead of a second "Log Today\'s Reading" button', async () => {
    render(<ActivitiesPaviaPlantTab {...baseProps} />);

    expect(await screen.findByRole('button', { name: '+ Log Daily Meters' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Log Today.s Reading/i })).not.toBeInTheDocument();
  });

  it('surfaces Belcy Bldg. 1" Commercial meter and custom meter labels when logged', async () => {
    customReadingOverride = {
      belcy_commercial_m3: 112,
      custom_meter_readings: { custom_flush_line: 15 },
    };
    customConfigOverride = {
      meter_labels: { intake_raw_m3: 'Intake Main 8"' },
      custom_meters: [
        {
          key: 'custom_flush_line',
          name: 'MMF Drain Meter',
          shortLabel: 'Drain',
          unit: 'm³',
          pfdStage: 'filtration',
          countAsDelivered: false,
          isActive: true,
          sortOrder: 10,
        },
      ],
    };
    render(<ActivitiesPaviaPlantTab {...baseProps} anchorDate="2026-12-01" today="2026-12-02" />);

    const pfd = await screen.findByRole('region', { name: 'Pavia Plant Process Flow Diagram' });
    expect(within(pfd).getByText(/Belcy Bldg\./i)).toBeInTheDocument();
    expect(within(pfd).getByText('Desludge: F1 2× · F2 2× · F3 0×')).toBeInTheDocument();
    expect(within(pfd).getByText('Desludge: C1 1× · C2 2×')).toBeInTheDocument();
    expect(screen.getAllByText(/Intake Main 8"/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/MMF Drain Meter/i).length).toBeGreaterThan(0);
  });

  it('shows read-only synced Desludging summary inside Daily Reading Modal without duplicate Clarifier run inputs', async () => {
    const user = userEvent.setup();
    render(<ActivitiesPaviaPlantTab {...baseProps} anchorDate="2026-12-02" today="2026-12-02" />);

    await screen.findByText('Clarifier / Settling Loss');
    await user.click(screen.getByRole('button', { name: '+ Log Daily Meters' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Expand' }));

    expect(within(dialog).getByText(/Desludging \(2026-12-02\):/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Floc 1–3: 2× \/ 2× \/ 0×/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Synced from Desludging logs/i)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Clarifier 1 Desludge Runs')).not.toBeInTheDocument();
  });

  it('keeps the brand navy btn-primary styling on + Log Daily Meters even when today reading is already logged', async () => {
    render(<ActivitiesPaviaPlantTab {...baseProps} anchorDate="2026-12-01" today="2026-12-01" />);

    const cta = await screen.findByRole('button', { name: '+ Log Daily Meters' });
    expect(cta).toHaveClass('btn', 'btn-primary', 'pavia-log-cta-btn');
  });
});
