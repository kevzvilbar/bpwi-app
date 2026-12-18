import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import RosterMobileViews from '@/components/RosterMobileViews';
import SiteDirectoryView from '@/components/SiteDirectoryView';
import { EmptyState, StatStrip } from '@/components/ui';
import { summarizeSiteDirectory, type SiteDirectoryEntry } from '@/lib/site-detail';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

describe('StatStrip and compact EmptyState', () => {
  it('renders every item in one labelled group with its detail text', () => {
    render(
      <StatStrip
        ariaLabel="Inventory summary"
        items={[
          { label: 'Needs restock', value: '4 sites', detail: '9 low · 4 out', tone: 'danger' },
          { label: 'Sites with stock', value: '12 / 20' },
        ]}
      />,
    );
    const group = screen.getByRole('group', { name: 'Inventory summary' });
    expect(within(group).getByText('4 sites')).toBeInTheDocument();
    expect(within(group).getByText('9 low · 4 out')).toBeInTheDocument();
    expect(within(group).getByText('12 / 20')).toBeInTheDocument();
  });

  it('renders the compact empty state as one status line without the dashed box', () => {
    const { container } = render(<EmptyState compact title="No field activities for Tue, 8 Dec." />);
    expect(screen.getByRole('status')).toHaveTextContent('No field activities for Tue, 8 Dec.');
    expect(container.querySelector('.empty-state')).toBeNull();
  });
});

describe('SiteDirectoryView status consolidation', () => {
  function entriesWith(overrides: Array<Partial<SiteDirectoryEntry>>): SiteDirectoryEntry[] {
    const base = summarizeSiteDirectory({
      today: '2026-12-06',
      catalogSites: overrides.map((_, i) => ({
        id: `w${i}`,
        name: `Test Well ${i + 1}`,
        area_code: 'BAR',
        site_type: 'well',
        network_group: 'bar_pr2_prr_dhp',
        sort_order: 10 + i,
      })),
      activities: [],
      siteInventories: [],
      pmTasks: [],
    });
    return base.map((e) => {
      const idx = Number(e.siteName.replace('Test Well ', '')) - 1;
      return { ...e, ...overrides[idx] };
    });
  }

  it('shows only the worst status as a pill and moves the rest into the counts text', () => {
    render(
      <SiteDirectoryView
        today="2026-12-06"
        entries={entriesWith([{ outStockCount: 1, lowStockCount: 2, openPmCount: 2 }])}
      />,
    );
    const card = screen.getByRole('link', { name: /Test Well 1/ });
    // One pill: the worst status.
    expect(within(card).getByText('1 out')).toHaveClass('badge');
    // The others are plain text in the counts line, not competing pills.
    expect(within(card).queryByText('2 low stock')).toBeNull();
    expect(card).toHaveTextContent('2 low stock · 2 PM open');
    expect(card.querySelectorAll('.badge.badge-danger, .badge.badge-warn, .badge.badge-info')).toHaveLength(1);
  });

  it('uses one restock meaning (low or out) for the tab and lists discrepancies separately', async () => {
    const user = userEvent.setup();
    render(
      <SiteDirectoryView
        today="2026-12-06"
        entries={entriesWith([
          { lowStockCount: 1 },
          { outStockCount: 2 },
          { discrepancyCount: 1 },
          {},
        ])}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Restock (2)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Discrepancies (1)' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Stock Alerts/ })).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'Restock (2)' }));
    expect(screen.getByText('Test Well 1')).toBeInTheDocument();
    expect(screen.getByText('Test Well 2')).toBeInTheDocument();
    expect(screen.queryByText('Test Well 3')).toBeNull();
    expect(screen.queryByText('Test Well 4')).toBeNull();
  });
});

describe('RosterMobileViews Day view navigation and coverage', () => {
  const shift = { id: 'sh-1', code: '7-4', description: 'Day Shift', duration_hours: 9, background_color: '#dbeafe', text_color: '#1e3a8a', is_off: false };
  const offShift = { id: 'sh-off', code: 'OFF', description: 'Off', duration_hours: 0, background_color: '#eee', text_color: '#333', is_off: true };
  const area = { id: 'ar-1', code: 'PL', name: 'Pavia Plant', category: 'plant', background_color: '#dcfce7', text_color: '#166534' };
  const days = [
    { date: '2026-12-01', dayNum: 1, dow: 2, dowLabel: 'Tue', isWeekend: false },
    { date: '2026-12-02', dayNum: 2, dow: 3, dowLabel: 'Wed', isWeekend: false },
  ];

  function renderRoster(over: { today: string; onGoMonth?: (d: number) => void }) {
    return render(
      <RosterMobileViews
        month="2026-12"
        monthLabel="December 2026"
        today={over.today}
        days={days}
        operators={[
          { id: 'op-1', full_name: 'Exo Rogador', position: 'Operator' },
          { id: 'op-2', full_name: 'Ana Cruz', position: 'Operator' },
          { id: 'op-3', full_name: 'Ben Diaz', position: 'Operator' },
        ]}
        operatorId="op-1"
        cell={
          new Map([
            ['op-1:2026-12-01', { operator_id: 'op-1', schedule_date: '2026-12-01', shift_type_id: 'sh-1', area_code_id: 'ar-1' }],
            ['op-2:2026-12-01', { operator_id: 'op-2', schedule_date: '2026-12-01', shift_type_id: 'sh-1', area_code_id: 'ar-1' }],
            ['op-3:2026-12-01', { operator_id: 'op-3', schedule_date: '2026-12-01', shift_type_id: 'sh-off', area_code_id: 'ar-1' }],
          ])
        }
        standbyMap={new Map()}
        shiftBy={new Map([['sh-1', shift], ['sh-off', offShift]])}
        areaBy={new Map([['ar-1', area]])}
        shifts={[shift, offShift]}
        canOperate
        editMode={false}
        onToggleEditMode={vi.fn()}
        onGoMonth={over.onGoMonth}
        onGoToday={vi.fn()}
        canEdit={false}
        onCellTap={vi.fn()}
        onCellMenu={vi.fn()}
      />,
    );
  }

  it('shows coverage as plain text, not chips, and keeps the legend one tap away', async () => {
    const user = userEvent.setup();
    renderRoster({ today: '2026-12-01', onGoMonth: vi.fn() });
    const line = screen.getByLabelText('Coverage for the selected day');
    expect(line).toHaveTextContent('2 on duty');
    expect(line).toHaveTextContent('0 standby');
    expect(line).toHaveTextContent('1 off');
    // Zero counts for leave are not shown, and nothing in the counts is tappable except Legend.
    expect(line).not.toHaveTextContent('leave');
    expect(line.querySelector('.badge')).toBeNull();
    expect(within(line).getAllByRole('button')).toHaveLength(1);
    await user.click(within(line).getByRole('button', { name: 'Open shift legend' }));
    expect(screen.getByRole('dialog', { name: 'Shift Legend' })).toBeInTheDocument();
  });

  it('has one set of arrows in Day view: month arrows are hidden and day arrows continue into the next month', async () => {
    const user = userEvent.setup();
    const onGoMonth = vi.fn();
    renderRoster({ today: '2026-12-02', onGoMonth });
    expect(screen.queryByRole('button', { name: 'Previous month in mobile roster' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next month in mobile roster' })).toBeNull();

    // 2 Dec is the last loaded day: Next day crosses into January.
    await user.click(screen.getByRole('button', { name: 'Next day' }));
    expect(onGoMonth).toHaveBeenCalledWith(1);
  });

  it('keeps the selected date and operator when switching between Month and Timeline', async () => {
    const user = userEvent.setup();
    renderRoster({ today: '2026-12-01', onGoMonth: vi.fn() });
    const openView = (name: string) => user.click(screen.getByRole('tab', { name }));
    const operator = () => screen.getByLabelText('Select operator for timeline');

    await openView('Month');
    expect(screen.getByRole('button', { name: /^1\s*2d/ })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: /^2\s*0d/ }));
    await openView('Timeline');
    await user.selectOptions(operator(), 'op-2');
    await openView('Month');
    expect(screen.getByRole('button', { name: /^2\s*0d/ })).toHaveAttribute('aria-pressed', 'true');
    await openView('Timeline');
    expect(operator()).toHaveValue('op-2');
  });

  it('brings month arrows back in the other views', async () => {
    const user = userEvent.setup();
    renderRoster({ today: '2026-12-01', onGoMonth: vi.fn() });
    await user.click(screen.getByRole('tab', { name: 'Week' }));
    expect(screen.getByRole('button', { name: 'Previous month in mobile roster' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month in mobile roster' })).toBeInTheDocument();
  });
});
