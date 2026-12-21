import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import MobileTaskCard from '@/components/MobileTaskCard';
import MobileView from '@/components/MobileView';
import PaviaCostRatesModal from '@/components/pavia-plant/PaviaCostRatesModal';
import PaviaPlantDashboard from '@/components/pavia-plant/PaviaPlantDashboard';
import PmPlanner from '@/components/PmPlanner';
import { buildPaviaPlantSummary } from '@/lib/pavia-plant-ops';

const costUpserts: Array<Record<string, unknown>> = [];
const costUpdates: Array<{ payload: Record<string, unknown>; ids: string[] }> = [];

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
        }),
      }),
      upsert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: async () => {
            if (table === 'pavia_plant_cost_rates') costUpserts.push(payload);
            return { data: { id: 'rate-new', ...payload }, error: null };
          },
        }),
      }),
      update: (payload: Record<string, unknown>) => ({
        in: (_col: string, ids: string[]) => ({
          select: async () => {
            if (table === 'pavia_plant_cost_rates') costUpdates.push({ payload, ids });
            return {
              data: ids.map((id) => ({
                id,
                organization_id: 'org-1',
                effective_date: '2026-10-27',
                power_rate_per_kwh: 15.09,
                power_meter_multiplier: 60,
                ...payload,
                notes: 'ILECO I Tariff',
              })),
              error: null,
            };
          },
        }),
      }),
    }),
  }),
}));

vi.mock('@/lib/supabase/realtime', () => ({
  subscribeVisibilityAwareChannel: vi.fn(() => vi.fn()),
}));

describe('Phase 4 mobile UX polish', () => {
  it('renders Log & Complete as a full-width primary row above + Notes and Quick Done', () => {
    render(
      <MobileTaskCard
        task={{
          id: 'pm-1',
          activity_type: 'FLUSH',
          title: 'BAR Phase 1 Flushing',
          locations: ['BAR Phase 1'],
          asset: null,
          assigned_operator_ids: ['op-1'],
          scheduled_date: '2026-12-06',
          status: 'planned',
          completed_at: null,
          remarks: null,
        }}
        today="2026-12-06"
        role="operator"
        operatorId="op-1"
        canClosePm
        canLogActivity
        opBy={new Map([['op-1', { full_name: 'Exo Rogador' }]])}
        remarksValue=""
        onRemarksChange={vi.fn()}
        busy={false}
        onOpenLogger={vi.fn()}
        onOpenCompleteModal={vi.fn()}
        onReopenTask={vi.fn()}
      />,
    );

    const logBtn = screen.getByRole('button', { name: 'Log & Complete' });
    expect(logBtn).toHaveClass('w-full');
    expect(logBtn.querySelector('svg')).toBeNull();
    expect(screen.getByText('BAR Phase 1 Flushing')).not.toHaveClass('badge');
    expect(screen.getByText('BAR Phase 1')).toHaveClass('mobile-task-location');
    expect(screen.getByRole('button', { name: '+ Notes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quick Done' })).toBeInTheDocument();
  });

  it('places the field search & links trigger as an inline icon button next to the view tabs', async () => {
    const user = userEvent.setup();
    render(
      <MobileView
        date="2026-12-06"
        today="2026-12-06"
        nowMinutes={600}
        orgId="org-1"
        userId="u-1"
        role="operator"
        operatorId="op-1"
        canClosePm
        canLogActivity
        operators={[{ id: 'op-1', full_name: 'Exo Rogador', position: 'Operator', phone_number: null, default_station: null }]}
        shifts={[]}
        areas={[]}
        assignments={[]}
        yesterdayAssignments={[]}
        standby={[]}
        tasks={[]}
        activityTypes={[]}
        error=""
      />,
    );

    const searchBtn = screen.getByRole('button', { name: 'Search and quick links' });
    expect(searchBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(searchBtn);
    expect(screen.getByRole('button', { name: 'Hide search and quick links' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('collapses Pavia missing dates behind a single-line toggle with short dates when expanded', async () => {
    const user = userEvent.setup();
    const summary = buildPaviaPlantSummary({
      fromDate: '2026-12-01',
      toDate: '2026-12-06',
      today: '2026-12-06',
      readings: [],
      priorReading: null,
      activities: [],
      rateHistory: [],
      consumableUnitCostsByCode: new Map(),
      plantConfig: null,
    });

    const onLogMissing = vi.fn();
    render(
      <PaviaPlantDashboard
        summary={summary}
        today="2026-12-06"
        canLogReadings
        canManageCosts={false}
        onLogMissingDate={onLogMissing}
      />,
    );

    const toggle = screen.getByRole('button', { name: /Missing 6 days/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: '2026-12-01' })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const shortDateBtn = screen.getByRole('button', { name: /1 Dec/i });
    await user.click(shortDateBtn);
    expect(onLogMissing).toHaveBeenCalledWith('2026-12-01');
  });

  it('exposes Jump to Today inside PmPlanner More SlideOver sheet', async () => {
    const user = userEvent.setup();
    render(
      <PmPlanner
        month="2026-12"
        today="2026-12-06"
        tasks={[]}
        activityTypes={[{ id: 'at-1', code: 'FLUSH', label: 'Flushing', short_label: 'Flush', color: '#0284c7', sort_order: 1 }]}
        operators={[]}
        shifts={[]}
        areas={[]}
        assignments={[]}
        standby={[]}
        orgId="org-1"
        canEdit
        canManageGensets
        canExportCsv
        error=""
      />,
    );

    await user.click(screen.getByRole('button', { name: 'More' }));
    const dialog = screen.getByRole('dialog', { name: 'PM Schedule Actions' });
    expect(within(dialog).getByRole('button', { name: 'Jump to Today' })).toBeInTheDocument();
  });

  it('unifies PaviaCostRatesModal to power tariff only while displaying live Inventory unit costs and clearing legacy overrides', async () => {
    costUpserts.length = 0;
    costUpdates.length = 0;
    const user = userEvent.setup();
    const onRatesUpdated = vi.fn();

    render(
      <PaviaCostRatesModal
        open
        orgId="org-1"
        today="2026-12-06"
        powerMeterMultiplier={60}
        unitCostsByCode={
          new Map([
            ['PAC', 53.57],
            ['POLYMER_CATIONIC', 328],
            ['CHLORINE_GRAN', 167],
            ['BAG_FILTER_5UM', 517.86],
          ])
        }
        rates={[
          {
            id: 'rate-1',
            effective_date: '2026-10-27',
            power_rate_per_kwh: 15.09,
            power_meter_multiplier: 60,
            pac_cost_per_kg: 53.57,
            polymer_cost_per_kg: 328,
            chlorine_gran_cost_per_kg: 167,
            chlorine_liq_cost_per_l: null,
            bag_filter_5um_cost_per_pc: 540,
            diesel_cost_per_l: null,
            notes: 'ILECO I Tariff',
          },
        ]}
        onClose={vi.fn()}
        onRatesUpdated={onRatesUpdated}
      />,
    );

    expect(screen.getByText('×60')).toBeInTheDocument();
    expect(screen.getByText(/5 µm Bag: ₱517\.86\/pc/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Edit in Inventory/i })).toHaveAttribute('href', '/inventory');

    // Legacy override banner clears old row overrides cleanly
    await user.click(screen.getByRole('button', { name: 'Clear Legacy Overrides' }));
    await waitFor(() => {
      expect(costUpdates).toHaveLength(1);
    });
    expect(costUpdates[0].ids).toEqual(['rate-1']);
    expect(costUpdates[0].payload.bag_filter_5um_cost_per_pc).toBeNull();

    // Saving power tariff syncs Plant Settings multiplier and nulls material overrides
    const powerInput = screen.getByLabelText('Power Tariff (PHP/kWh)');
    await user.clear(powerInput);
    await user.type(powerInput, '15.25');
    await user.click(screen.getByRole('button', { name: 'Save Power Tariff' }));

    await waitFor(() => {
      expect(costUpserts).toHaveLength(1);
    });
    expect(costUpserts[0].power_rate_per_kwh).toBe(15.25);
    expect(costUpserts[0].power_meter_multiplier).toBe(60);
    expect(costUpserts[0].bag_filter_5um_cost_per_pc).toBeNull();
    expect(costUpserts[0].pac_cost_per_kg).toBeNull();
  });
});
