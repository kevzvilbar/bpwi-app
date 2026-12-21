import type React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ActivitiesMonitor from '@/components/ActivitiesMonitor';
import type { DailyActivityRow } from '@/lib/activity-types';

const updatePayloads: Array<{ payload: Record<string, unknown>; ids: string[] }> = [];
const mockRows = new Map<string, DailyActivityRow>();

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn() }),
}));

vi.mock('@/lib/supabase/realtime', () => ({
  subscribeVisibilityAwareChannel: () => () => {},
}));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table === 'daily_activities') {
        return {
          update: (payload: Record<string, unknown>) => ({
            eq: (_col: string, val: string) => ({
              select: () => ({
                single: async () => {
                  updatePayloads.push({ payload, ids: [val] });
                  const existing = mockRows.get(val);
                  const updated = existing ? ({ ...existing, ...payload } as DailyActivityRow) : null;
                  if (updated) mockRows.set(val, updated);
                  return { data: updated, error: null };
                },
              }),
            }),
            in: (_col: string, vals: string[]) => ({
              select: async () => {
                updatePayloads.push({ payload, ids: vals });
                const rows = vals
                  .map((id) => {
                    const existing = mockRows.get(id);
                    if (!existing) return null;
                    const updated = { ...existing, ...payload } as DailyActivityRow;
                    mockRows.set(id, updated);
                    return updated;
                  })
                  .filter(Boolean) as DailyActivityRow[];
                return { data: rows, error: null };
              },
            }),
          }),
        };
      }
      if (table === 'daily_activity_revisions') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

const OPERATORS = [
  { id: 'op-1', full_name: 'Juan Dela Cruz', position: 'Operator', phone_number: null, default_station: 'PL' },
  { id: 'op-2', full_name: 'Maria Clara', position: 'Operator', phone_number: null, default_station: 'W4' },
];

const SHIFTS = [
  {
    id: 'shift-1',
    code: 'D1',
    description: 'Day Shift',
    duration_hours: 8,
    start_time: '06:00',
    end_time: '14:00',
    background_color: '#dbeafe',
    text_color: '#1e3a8a',
    is_off: false,
  },
];

const AREAS = [
  { id: 'area-1', code: 'PL', name: 'Pavia Plant', category: 'station', background_color: '#dcfce7', text_color: '#166534' },
  { id: 'area-2', code: 'W4', name: 'Well 4 BAR', category: 'station', background_color: '#dbeafe', text_color: '#1e40af' },
];

const ASSIGNMENTS = [
  { operator_id: 'op-1', schedule_date: '2026-12-05', shift_type_id: 'shift-1', area_code_id: 'area-1' },
  { operator_id: 'op-2', schedule_date: '2026-12-05', shift_type_id: 'shift-1', area_code_id: 'area-2' },
];

const BASE_ACTIVITIES: DailyActivityRow[] = [
  {
    id: 'act-1',
    organization_id: 'org-1',
    activity_date: '2026-12-05',
    logged_by: 'u-op-1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: 'shift-1',
    area_code_id: 'area-1',
    site_or_well: 'Well 1 Pump',
    block_lot: null,
    activity_type: 'pump_monitoring',
    pm_task_id: null,
    status: 'submitted',
    started_at: null,
    completed_at: '2026-12-05T08:30:00+08:00',
    gps_lat: 10.775,
    gps_lng: 122.541,
    notes: 'Nominal discharge pressure.',
    details: { gpsSource: 'device', gpsAccuracyM: 3 },
    photo_urls: ['https://example.com/photo-1.jpg'],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    photo_hold: false,
    photo_hold_by: null,
    photo_hold_at: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    created_at: '2026-12-05T08:30:00+08:00',
    updated_at: '2026-12-05T08:30:00+08:00',
  },
  {
    id: 'act-2',
    organization_id: 'org-1',
    activity_date: '2026-12-05',
    logged_by: 'u-op-2',
    lead_operator_id: 'op-2',
    crew_operator_ids: [],
    shift_type_id: 'shift-1',
    area_code_id: 'area-2',
    site_or_well: 'Main Booster',
    block_lot: null,
    activity_type: 'water_sampling',
    pm_task_id: null,
    status: 'submitted',
    started_at: null,
    completed_at: '2026-12-05T09:15:00+08:00',
    gps_lat: null,
    gps_lng: null,
    notes: 'Chlorine residual within spec.',
    details: { chlorineResidual: 0.6 },
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    photo_hold: false,
    photo_hold_by: null,
    photo_hold_at: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    created_at: '2026-12-05T09:15:00+08:00',
    updated_at: '2026-12-05T09:15:00+08:00',
  },
];

function renderMonitor(overrides: Partial<React.ComponentProps<typeof ActivitiesMonitor>> = {}) {
  return render(
    <ActivitiesMonitor
      date="2026-12-05"
      today="2026-12-05"
      orgId="org-1"
      orgName="BPWI"
      userId="u-mgr"
      role="manager"
      canDispatchJobOrders
      operatorId={null}
      canLogActivity={false}
      canLogSampleActivity={false}
      canVerifyActivity={true}
      isAdmin={false}
      operators={OPERATORS}
      profiles={[{ id: 'u-mgr', full_name: 'Kevin Vilbar', job_title: 'Department Head', role: 'manager' }]}
      shifts={SHIFTS}
      areas={AREAS}
      assignments={ASSIGNMENTS}
      standby={[]}
      pmTasks={[]}
      activities={BASE_ACTIVITIES}
      jobOrders={[]}
      handovers={[]}
      paviaTodayReadingLogged={true}
      schemaWarning=""
      {...overrides}
    />,
  );
}

describe('ActivitiesMonitor Stage 1 & Stage 2 upgrades', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updatePayloads.length = 0;
    mockRows.clear();
    for (const row of BASE_ACTIVITIES) mockRows.set(row.id, { ...row });
  });

  it('opens Pressure Monitor from the Activities tabs', () => {
    renderMonitor();
    fireEvent.click(screen.getByRole('tab', { name: 'Pressure Monitor' }));
    expect(push).toHaveBeenCalledWith('/activities/pressure');
  });

  it('renders joined Today summary band, 1-line crew strip, aligned list headers, and dedicated SlideOver detail panel', async () => {
    const user = userEvent.setup();
    renderMonitor();

    // Joined Today summary band
    const summary = screen.getByRole('region', { name: 'Today operations summary' });
    expect(within(summary).getByText('Crew on Duty')).toBeInTheDocument();
    expect(within(summary).getByText('Logged Activities')).toBeInTheDocument();
    expect(within(summary).getByText('Open Job Orders')).toBeInTheDocument();
    expect(within(summary).getByText('Plant Meter')).toBeInTheDocument();

    // 1-line Duty strip expands on click
    const expandBtn = screen.getByRole('button', { name: 'Matrix' });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(expandBtn);
    expect(screen.getByRole('button', { name: 'Collapse' })).toHaveAttribute('aria-expanded', 'true');

    // Aligned headers & outline Verify button
    expect(screen.getByText('Activity')).toBeInTheDocument();
    expect(screen.getByText('Site')).toBeInTheDocument();
    const verifyButtons = screen.getAllByRole('button', { name: 'Verify' });
    expect(verifyButtons.length).toBe(2);
    expect(verifyButtons[0].className).toContain('btn-outline-verify');

    // Open dedicated SlideOver record
    const detailsButtons = screen.getAllByRole('button', { name: 'Details' });
    await user.click(detailsButtons[0]);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Site / Well')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Well 1 Pump' })).toHaveAttribute(
      'href',
      '/sites/Well%201%20Pump',
    );
    expect(within(dialog).getByText('Location Map')).toBeInTheDocument();
    expect(within(dialog).getByTitle(/GPS map preview/i)).toBeInTheDocument();
    expect(within(dialog).getByText('History Timeline')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Print Report' })).toBeInTheDocument();
  });

  it('supports bulk verify checkboxes, Undo toast reversal, and keyboard shortcuts', async () => {
    const user = userEvent.setup();
    renderMonitor();

    // Select all verifiable logs and click Bulk Verify
    await user.click(screen.getByRole('checkbox', { name: 'Select all verifiable logs' }));
    expect(screen.getByText('2 selected for verification')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Verify Selected (2)' }));

    await waitFor(() => {
      expect(updatePayloads.length).toBe(1);
    });
    expect(updatePayloads[0].ids).toEqual(['act-1', 'act-2']);
    expect(updatePayloads[0].payload.status).toBe('verified');

    // Undo toast appears and reverses verification
    const statusToast = await screen.findByRole('status');
    expect(within(statusToast).getByText('2 logs marked verified')).toBeInTheDocument();
    await user.click(within(statusToast).getByRole('button', { name: 'Undo' }));

    await waitFor(() => {
      expect(updatePayloads.length).toBe(3);
    });
    expect(updatePayloads[1].payload.status).toBe('submitted');
    expect(updatePayloads[2].payload.status).toBe('submitted');

    // Keyboard shortcuts: j -> Enter opens SlideOver, Escape closes
    await user.keyboard('j{Enter}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('guards keyboard shortcuts against modifier keys, focused buttons, and background row while panel is open', async () => {
    const user = userEvent.setup();
    renderMonitor();

    // 1. Ctrl+V / Cmd+V must NOT verify a highlighted row
    await user.keyboard('j');
    await user.keyboard('{Control>}v{/Control}');
    await user.keyboard('{Meta>}v{/Meta}');
    expect(updatePayloads).toHaveLength(0);

    // 2. Pressing Enter on a focused button must NOT hijack and open row 0's SlideOver
    const matrixBtn = screen.getByRole('button', { name: 'Matrix' });
    matrixBtn.focus();
    expect(matrixBtn).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Collapse' })).toHaveAttribute('aria-expanded', 'true');

    // 3. Highlight row 0 with J, open row 1's Details panel, press V -> verifies ONLY act-2
    const detailsButtons = screen.getAllByRole('button', { name: 'Details' });
    await user.click(detailsButtons[1]);
    expect(within(screen.getByRole('dialog')).getByText('Main Booster')).toBeInTheDocument();

    // Move focus away from any button onto dialog/body so 'v' triggers shortcut
    (document.activeElement as HTMLElement | null)?.blur?.();
    await user.keyboard('v');

    await waitFor(() => {
      expect(updatePayloads).toHaveLength(1);
    });
    expect(updatePayloads[0].ids).toEqual(['act-2']);
    expect(updatePayloads[0].payload.status).toBe('verified');
  });

  it('verifies an unverified row when swiped right (dx >= 72)', async () => {
    renderMonitor();
    const rowEl = screen.getAllByRole('button', { name: 'Details' })[0].closest('.activity-list-row') as HTMLElement;
    expect(rowEl).toBeTruthy();

    fireEvent.touchStart(rowEl, { touches: [{ clientX: 20, clientY: 100 }] });
    fireEvent.touchMove(rowEl, { touches: [{ clientX: 110, clientY: 102 }] });
    fireEvent.touchEnd(rowEl);

    await waitFor(() => {
      expect(updatePayloads).toHaveLength(1);
    });
    expect(updatePayloads[0].ids).toEqual(['act-1']);
    expect(updatePayloads[0].payload.status).toBe('verified');
  });

  it('shows "meter due" once: the banner carries the alarm with a link to /pavia-plant?log=1, the KPI stays calm, and Monitor has 5 tabs', () => {
    renderMonitor({ paviaTodayReadingLogged: false, canLogActivity: true });
    expect(screen.getByRole('heading', { level: 1, name: 'Operations Monitor' })).toBeInTheDocument();
    const logLink = screen.getByRole('link', { name: /^Log/ });
    expect(logLink).toHaveAttribute('href', '/pavia-plant?log=1');
    const summary = screen.getByRole('region', { name: 'Today operations summary' });
    expect(within(summary).getByText('Not yet')).toBeInTheDocument();
    expect(within(summary).queryByText('Due')).not.toBeInTheDocument();
    // Pressure is available beside the feed for field and office users.
    const tabList = screen.getByRole('tablist', { name: 'Activity monitoring sections' });
    expect(within(tabList).getAllByRole('tab')).toHaveLength(5);
    expect(within(tabList).getByRole('tab', { name: 'Pressure Monitor' })).toBeVisible();
    expect(within(tabList).queryByRole('tab', { name: 'Pavia Plant' })).not.toBeInTheDocument();
    expect(within(tabList).queryByRole('tab', { name: 'KPIs & Fuel' })).not.toBeInTheDocument();
    expect(within(tabList).queryByRole('tab', { name: 'Water Loss' })).not.toBeInTheDocument();
  });

  it('shows the Pavia meter reminder to schedulers without a dead Log meters button', () => {
    renderMonitor({
      role: 'scheduler',
      isAdmin: false,
      canLogActivity: false,
      canVerifyActivity: true,
      paviaTodayReadingLogged: false,
    });
    const alertRegion = screen.getByRole('status', { name: 'Operations alerts' });
    expect(within(alertRegion).getByText(/Pavia Plant Meter Reading Due/i)).toBeInTheDocument();
    expect(within(alertRegion).queryByRole('link', { name: /^Log/ })).not.toBeInTheDocument();
    expect(within(alertRegion).queryByRole('button', { name: /^Log/ })).not.toBeInTheDocument();
  });

  it('shows the Head flag comment inline in list view and in a top banner for the sender', () => {
    renderMonitor({
      role: 'operator',
      isAdmin: false,
      canVerifyActivity: false,
      canLogActivity: true,
      userId: 'user-op',
      operatorId: 'op-1',
      profiles: [{ id: 'head-1', full_name: 'Engr. Santos', job_title: 'Department Head', role: 'manager' }],
      activities: [
        {
          ...BASE_ACTIVITIES[0],
          id: 'act-flagged-1',
          logged_by: 'user-op',
          status: 'flagged',
          verified_by: 'head-1',
          verified_at: '2026-04-10T03:00:00Z',
          review_note: 'Recheck pump discharge pressure reading',
        },
      ],
    });

    expect(screen.getByText(/Flagged log \(Engr\. Santos\):/i)).toBeInTheDocument();
    expect(screen.getByText(/Supervisor Note:/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Recheck pump discharge pressure reading/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('button', { name: 'Fix & Resubmit' }).length).toBeGreaterThanOrEqual(1);
  });

  it('keeps a flagged log from an earlier day in the operator banner with its date', () => {
    renderMonitor({
      role: 'operator',
      isAdmin: false,
      canVerifyActivity: false,
      canLogActivity: true,
      userId: 'user-op',
      operatorId: 'op-1',
      activities: [],
      reviewQueue: [
        {
          ...BASE_ACTIVITIES[0],
          id: 'act-old-flag',
          activity_date: '2026-12-01',
          logged_by: 'user-op',
          status: 'flagged',
          review_note: 'Photo is blurry',
        },
      ],
    });
    expect(screen.getByText(/Flagged log/i)).toBeInTheDocument();
    expect(screen.getByText(/\(Dec 1\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fix & Resubmit' })).toBeInTheDocument();
  });

  it('tells reviewers how many corrected logs wait for a re-check, including from other days', () => {
    renderMonitor({
      reviewQueue: [
        {
          ...BASE_ACTIVITIES[0],
          id: 'act-revised',
          activity_date: '2026-12-02',
          logged_by: 'u-op-1',
          status: 'submitted',
          review_note: 'Flagged earlier: recheck pressure',
        },
      ],
    });
    const alertRegion = screen.getByRole('status', { name: 'Operations alerts' });
    expect(within(alertRegion).getByText(/1 corrected log waiting for your re-check/i)).toBeInTheDocument();
    expect(within(alertRegion).getByText(/Dec 2/)).toBeInTheDocument();
    expect(within(alertRegion).getByRole('button', { name: /Review \(1\)/ })).toBeInTheDocument();
  });

  it('lists flagged logs before other logs for the day', () => {
    renderMonitor({
      role: 'admin',
      isAdmin: true,
      canVerifyActivity: true,
      userId: 'u-admin',
      activities: [
        BASE_ACTIVITIES[0],
        { ...BASE_ACTIVITIES[1], status: 'flagged', review_note: 'Redo sample' },
      ],
    });
    const flaggedRow = screen.getAllByText(/Main Booster/)[0];
    const normalRow = screen.getAllByText(/Well 1 Pump/)[0];
    expect(flaggedRow.compareDocumentPosition(normalRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Flagged \(1\)$/ })).toBeInTheDocument();
  });

  it('prevents an admin from verifying their own log via row button, bulk checkbox, or SlideOver footer', async () => {
    const user = userEvent.setup();
    renderMonitor({
      role: 'admin',
      isAdmin: true,
      canLogActivity: true,
      canVerifyActivity: true,
      userId: 'u-op-1', // matches act-1.logged_by
      operatorId: 'op-1', // matches act-1.lead_operator_id (own work)
    });

    // Only act-2 (logged by u-op-2) should have a Verify button; act-1 (logged by u-op-1) must not.
    const verifyButtons = screen.getAllByRole('button', { name: 'Verify' });
    expect(verifyButtons).toHaveLength(1);

    // Select all verifiable logs should select only act-2 (1 log), and act-1 checkbox is disabled
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes[1]).toBeDisabled();
    expect(checkboxes[2]).not.toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'Select all verifiable logs' }));
    expect(screen.getByText('1 selected for verification')).toBeInTheDocument();

    // Open act-1 SlideOver -> no Verify button in footer
    const detailsButtons = screen.getAllByRole('button', { name: 'Details' });
    await user.click(detailsButtons[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: 'Verify' })).not.toBeInTheDocument();
  });

  it('allows an admin to verify a proxy log created for another operator (migration 085)', async () => {
    const user = userEvent.setup();
    const proxyAct: DailyActivityRow = {
      ...BASE_ACTIVITIES[0],
      id: 'act-proxy',
      logged_by: 'u-admin',
      lead_operator_id: 'op-1', // logged for another operator
    };
    mockRows.set('act-proxy', { ...proxyAct });

    renderMonitor({
      role: 'admin',
      isAdmin: true,
      canLogActivity: true,
      canVerifyActivity: true,
      userId: 'u-admin',
      operatorId: null,
      activities: [proxyAct],
    });

    // Verify button is shown on row and bulk checkbox is enabled
    expect(screen.getAllByRole('button', { name: 'Verify' })).toHaveLength(1);
    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes[1]).not.toBeDisabled();

    // Verify button is also available inside SlideOver footer
    await user.click(screen.getByRole('button', { name: 'Details' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Verify' })).toBeInTheDocument();
  });

  it('collapses multiple top alerts into a single one-line bar that expands on demand', async () => {
    const user = userEvent.setup();
    renderMonitor({
      isAdmin: false,
      canLogActivity: true,
      canVerifyActivity: true,
      paviaTodayReadingLogged: false,
      schemaWarning: 'Apply latest migration.',
      facilityStatuses: [
        {
          site: 'Well 4 BAR',
          state: 'shutdown',
          cause: 'Grid outage',
          since: '2026-12-05T01:00:00Z',
          activityId: 'out-1',
        },
      ],
    });

    const alertRegion = screen.getByRole('alert', { name: 'Operations alerts' });
    expect(within(alertRegion).getByText(/Facility status:/i)).toBeInTheDocument();
    // Secondary alerts stay hidden until "+2 more" is expanded
    expect(within(alertRegion).queryByText(/Setup Notice:/i)).not.toBeInTheDocument();
    const expandBtn = within(alertRegion).getByRole('button', { name: '+2 more' });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(expandBtn);
    expect(within(alertRegion).getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(alertRegion).getByText(/Setup Notice:/i)).toBeInTheDocument();
    expect(within(alertRegion).getByRole('link', { name: /^Log/ })).toHaveAttribute('href', '/pavia-plant?log=1');
  });
});
