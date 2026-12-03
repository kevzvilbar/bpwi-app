import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ActivitiesPaviaPlantTab from '@/components/ActivitiesPaviaPlantTab';
import type {
  PaviaCostRateRow,
  PaviaDailyReadingRow,
  PaviaPlantActivityRow,
} from '@/lib/pavia-plant-ops';

const queriedTables: string[] = [];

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
    verified_by: null,
    verified_at: null,
  },
];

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
];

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
  },
];

const ITEMS = [
  { code: 'BAG_FILTER_5UM', unit_cost: 300 },
  { code: 'PAC', unit_cost: 40 },
];

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      queriedTables.push(table);
      if (table === 'pavia_plant_daily_readings') {
        const makeRangeOrBaseline = (isBaseline: boolean) => ({
          order: () =>
            isBaseline
              ? { limit: async () => ({ data: [READINGS[0]], error: null }) }
              : Promise.resolve({ data: [READINGS[1]], error: null }),
        });
        return {
          select: () => ({
            gte: () => ({ lte: () => makeRangeOrBaseline(false) }),
            lt: () => makeRangeOrBaseline(true),
          }),
          upsert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: async () => ({
                data: { id: 'rd-new', verified_by: null, verified_at: null, ...payload },
                error: null,
              }),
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
      if (table === 'pavia_plant_cost_rates') {
        return {
          select: () => ({
            order: async () => ({ data: RATES, error: null }),
          }),
        };
      }
      if (table === 'consumable_items') {
        return {
          select: () => ({
            eq: async () => ({ data: ITEMS, error: null }),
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
  });

  it('shows production costs (Chem + Power), New bag filter line at ₱0 for washed, and Cost & Tariff Rates for Heads/Admin', async () => {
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

    await waitFor(() => {
      expect(screen.getByText('Production Cost Summary (Heads & Admin Only)')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: /Cost & Tariff Rates/i })).toBeInTheDocument();
    expect(screen.getAllByText('₱3,400.00').length).toBeGreaterThan(0); // 1000 PAC + 400 Poly + 2000 Power
    expect(screen.getAllByText('₱600.00').length).toBeGreaterThan(0); // 2 new bags * 300; 4 washed = ₱0
    expect(screen.getByText(/4 washed @ ₱0/i)).toBeInTheDocument();
    expect(screen.getByText('₱8.10 / m³')).toBeInTheDocument(); // 3400 / 420 dist m3
  });

  it('hides ALL ₱ cost cards, cost charts, rate queries, and cost controls for operators while allowing live daily meter entry', async () => {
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
      expect(screen.getByText('Pavia Plant Process Water Balance (PFD Flow)')).toBeInTheDocument();
    });

    // Operational meters & volumes render cleanly (raw power delta = 20 kWh when cost rate table is restricted)
    expect(screen.getAllByText(/500.*m³/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/20.*kWh/).length).toBeGreaterThan(0);
    expect(screen.getByText(/2 new · 4 washed/i)).toBeInTheDocument();

    // Zero cost visibility or rate-table fetches for operators
    expect(queriedTables).not.toContain('pavia_plant_cost_rates');
    expect(screen.queryByRole('button', { name: /Cost & Tariff Rates/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Production Cost Summary/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/₱/)).not.toBeInTheDocument();

    // Operator can open + Log Daily Meters and see previous reading + live delta preview
    await user.click(screen.getByRole('button', { name: '+ Log Daily Meters' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Prev: 120 kWh')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Power Meter Reading'), '145');
    expect(within(dialog).getByText('+25 kWh')).toBeInTheDocument();
  });
});
