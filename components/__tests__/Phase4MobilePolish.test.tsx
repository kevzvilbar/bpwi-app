import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import MobileTaskCard from '@/components/MobileTaskCard';
import MobileView from '@/components/MobileView';
import PaviaPlantDashboard from '@/components/pavia-plant/PaviaPlantDashboard';
import PmPlanner from '@/components/PmPlanner';
import { buildPaviaPlantSummary } from '@/lib/pavia-plant-ops';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({ data: [], error: null }),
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
        canExportCsv
        error=""
      />,
    );

    await user.click(screen.getByRole('button', { name: 'More' }));
    const dialog = screen.getByRole('dialog', { name: 'PM Schedule Actions' });
    expect(within(dialog).getByRole('button', { name: 'Jump to Today' })).toBeInTheDocument();
  });
});
