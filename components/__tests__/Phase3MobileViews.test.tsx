import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import MobileView from '@/components/MobileView';
import MobileTaskCard from '@/components/MobileTaskCard';
import RosterMobileViews from '@/components/RosterMobileViews';
import PaviaPlantHeaderBar from '@/components/pavia-plant/PaviaPlantHeaderBar';
import PmPlanner from '@/components/PmPlanner';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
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

describe('Phase 3 mobile density & sheet refinements', () => {
  it('renders Today greeting, navy hero next-task card, inline Pavia meters due link, and collapsible task notes', async () => {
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
        paviaTodayReadingLogged={false}
        operators={[{ id: 'op-1', full_name: 'Exo John Rogador', position: 'Plant Operator', phone_number: null, default_station: null }]}
        shifts={[{ id: 'sh-1', code: '7-4', description: '7am-4pm', is_off: false, start_time: '07:00', end_time: '16:00', background_color: '#dbeafe', text_color: '#1e3a8a' }]}
        areas={[{ id: 'ar-1', code: 'PL', name: 'Pavia Plant', category: 'plant' }]}
        assignments={[{ operator_id: 'op-1', shift_type_id: 'sh-1', area_code_id: 'ar-1' }]}
        yesterdayAssignments={[]}
        standby={[]}
        tasks={[
          {
            id: 'pm-1',
            activity_type: 'FLUSH',
            title: 'BAR Mainline Flushing',
            locations: ['BAR Phase 1'],
            asset: null,
            assigned_operator_ids: ['op-1'],
            scheduled_date: '2026-12-06',
            status: 'planned',
            completed_at: null,
            remarks: null,
          },
          {
            id: 'pm-2',
            activity_type: 'TANK',
            title: 'Pavia EWT Inspection',
            locations: ['Pavia Plant'],
            asset: null,
            assigned_operator_ids: ['op-1'],
            scheduled_date: '2026-12-07',
            status: 'planned',
            completed_at: null,
            remarks: null,
          },
        ]}
        activityTypes={[{ code: 'FLUSH', label: 'Flushing', short_label: 'Flush', color: '#0284c7' }]}
        syncStatus={{
          online: true,
          snapshotDate: '2026-12-06',
          savedLabel: '08:00 AM',
          refreshing: false,
          onRefresh: vi.fn(),
        }}
        error=""
      />,
    );

    expect(screen.getByText('Hi, Exo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Pavia meters due/ })).toHaveAttribute('href', '/pavia-plant?log=1');
    expect(screen.getByRole('button', { name: 'Log Activity for Next Task' })).toBeInTheDocument();

    // Notes input stays hidden on cards until user clicks "+ Notes"
    const kanban = screen.getByLabelText('Upcoming tasks');
    expect(within(kanban).queryByLabelText('Completion remarks')).not.toBeInTheDocument();
    const notesButtons = within(kanban).getAllByRole('button', { name: '+ Notes' });
    await user.click(notesButtons[0]);
    expect(within(kanban).getByLabelText('Completion remarks')).toBeInTheDocument();
  });

  it('toggles MobileTaskCard completion remarks input via + Notes button', async () => {
    const user = userEvent.setup();
    render(
      <MobileTaskCard
        task={{
          id: 'pm-3',
          activity_type: 'FLUSH',
          title: 'PRR Hydrant Check',
          locations: ['PRR Village 2'],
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

    expect(screen.queryByLabelText('Completion remarks')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ Notes' }));
    expect(screen.getByLabelText('Completion remarks')).toBeInTheDocument();
  });

  it('renders RosterMobileViews with compact month header, 7-day tappable strip, You card, and Legend SlideOver', async () => {
    const user = userEvent.setup();
    const shift = {
      id: 'sh-1',
      code: '7-4',
      description: 'Day Shift',
      duration_hours: 8,
      background_color: '#dbeafe',
      text_color: '#1e3a8a',
      is_off: false,
    };
    const area = {
      id: 'ar-1',
      code: 'PL',
      name: 'Pavia Plant',
      category: 'plant',
      background_color: '#dcfce7',
      text_color: '#166534',
    };
    const decDays = [
      { date: '2026-12-06', dayNum: 6, dow: 0, dowLabel: 'Sun', isWeekend: true },
      { date: '2026-12-07', dayNum: 7, dow: 1, dowLabel: 'Mon', isWeekend: false },
    ];
    const janDays = [
      { date: '2027-01-01', dayNum: 1, dow: 5, dowLabel: 'Fri', isWeekend: false },
      { date: '2027-01-02', dayNum: 2, dow: 6, dowLabel: 'Sat', isWeekend: true },
    ];
    const janShift = {
      id: 'sh-2',
      code: '12-8',
      description: 'Night Shift',
      duration_hours: 8,
      background_color: '#fef3c7',
      text_color: '#92400e',
      is_off: false,
    };

    const { rerender } = render(
      <RosterMobileViews
        month="2026-12"
        monthLabel="December 2026"
        today="2026-12-06"
        days={decDays}
        operators={[
          { id: 'op-1', full_name: 'Exo Rogador', position: 'Operator' },
          { id: 'op-2', full_name: 'Ana Cruz', position: 'Operator' },
        ]}
        operatorId="op-1"
        cell={
          new Map([
            ['op-1:2026-12-06', { operator_id: 'op-1', schedule_date: '2026-12-06', shift_type_id: 'sh-1', area_code_id: 'ar-1' }],
            ['op-1:2027-01-01', { operator_id: 'op-1', schedule_date: '2027-01-01', shift_type_id: 'sh-2', area_code_id: 'ar-1' }],
          ])
        }
        standbyMap={new Map()}
        shiftBy={new Map([['sh-1', shift], ['sh-2', janShift]])}
        areaBy={new Map([['ar-1', area]])}
        shifts={[shift, janShift]}
        canOperate
        editMode={false}
        onToggleEditMode={vi.fn()}
        onGoMonth={vi.fn()}
        onGoToday={vi.fn()}
        canEdit={false}
        onCellTap={vi.fn()}
        onCellMenu={vi.fn()}
      />,
    );

    expect(screen.getByText('December 2026')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Select day' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Select day' })).not.toBeInTheDocument();
    expect(screen.getByText(/You · 7-4/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open shift legend' }));
    expect(screen.getByRole('dialog', { name: 'Shift Legend' })).toBeInTheDocument();
    expect(screen.getByText('Day Shift')).toBeInTheDocument();

    rerender(
      <RosterMobileViews
        month="2027-01"
        monthLabel="January 2027"
        today="2026-12-06"
        days={janDays}
        operators={[
          { id: 'op-1', full_name: 'Exo Rogador', position: 'Operator' },
          { id: 'op-2', full_name: 'Ana Cruz', position: 'Operator' },
        ]}
        operatorId="op-1"
        cell={
          new Map([
            ['op-1:2026-12-06', { operator_id: 'op-1', schedule_date: '2026-12-06', shift_type_id: 'sh-1', area_code_id: 'ar-1' }],
            ['op-1:2027-01-01', { operator_id: 'op-1', schedule_date: '2027-01-01', shift_type_id: 'sh-2', area_code_id: 'ar-1' }],
          ])
        }
        standbyMap={new Map()}
        shiftBy={new Map([['sh-1', shift], ['sh-2', janShift]])}
        areaBy={new Map([['ar-1', area]])}
        shifts={[shift, janShift]}
        canOperate
        editMode={false}
        onToggleEditMode={vi.fn()}
        onGoMonth={vi.fn()}
        onGoToday={vi.fn()}
        canEdit={false}
        onCellTap={vi.fn()}
        onCellMenu={vi.fn()}
      />,
    );

    expect(screen.getByText('January 2027')).toBeInTheDocument();
    expect(screen.getByText(/You · 12-8/i)).toBeInTheDocument();
    expect(screen.getByText(/Fri, 1 Jan · Exo Rogador/i)).toBeInTheDocument();
  });

  it('opens PaviaPlantHeaderBar More SlideOver with secondary actions and quick-log items', async () => {
    const user = userEvent.setup();
    render(
      <PaviaPlantHeaderBar
        today="2026-12-06"
        selectedMonth="2026-12"
        fromDate="2026-12-01"
        toDate="2026-12-31"
        customRange={false}
        loading={false}
        schemaMissing={false}
        canLogReadings
        canManageCosts
        showQuickLog
        isCockpitPage
        readingDue
        onLogDailyMeters={vi.fn()}
        onOpenConfig={vi.fn()}
        onOpenRates={vi.fn()}
        onExportCsv={vi.fn()}
        onPrint={vi.fn()}
        onQuickLog={vi.fn()}
        onApplyMonth={vi.fn()}
        onSetCustomRange={vi.fn()}
        onSetFromDate={vi.fn()}
        onSetToDate={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'More' }));
    const dialog = screen.getByRole('dialog', { name: 'Pavia Plant Tools & Actions' });
    expect(within(dialog).getByRole('button', { name: 'Plant Settings' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '+ PAC / Polymer' })).toBeInTheDocument();
  });

  it('opens PmPlanner More SlideOver with consolidated secondary schedule actions', async () => {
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
    expect(within(dialog).getByRole('button', { name: 'Export .ics' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Print / Save PDF' })).toBeInTheDocument();
  });
});
