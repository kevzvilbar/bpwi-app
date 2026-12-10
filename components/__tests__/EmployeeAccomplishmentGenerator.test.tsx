import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EmployeeAccomplishmentGenerator from '@/components/EmployeeAccomplishmentGenerator';
import type { AccomplishmentReportRow, PaviaDailyReadingForReport } from '@/lib/accomplishment-form';
import type { DailyActivityRow } from '@/lib/activity-types';

type QueryResult<T = unknown> = Promise<{ data: T; error: { code?: string; message: string } | null }>;

const activityFilters: Array<{ op: string; args: unknown[] }> = [];
const reportFilters: Array<{ op: string; args: unknown[] }> = [];
const paviaFilters: Array<{ op: string; args: unknown[] }> = [];
const activitiesMock = vi.fn<() => QueryResult<DailyActivityRow[]>>();
const reportsMock = vi.fn<() => QueryResult<AccomplishmentReportRow[]>>();
const paviaReadingsMock = vi.fn<() => QueryResult<PaviaDailyReadingForReport[]>>();
const assignmentsMock = vi.fn<() => QueryResult<Array<{ operator_id: string; schedule_date: string; shift_type_id: string | null }>>>();

function makeActivityChain() {
  const chain: {
    eq: (...args: unknown[]) => typeof chain;
    in: (...args: unknown[]) => typeof chain;
    order: (...args: unknown[]) => typeof chain;
    or: (...args: unknown[]) => typeof chain;
    then: (
      onFulfilled?: ((v: { data: DailyActivityRow[]; error: { message: string } | null }) => unknown) | null,
      onRejected?: ((e: unknown) => unknown) | null,
    ) => Promise<unknown>;
  } = {
    eq: (...args: unknown[]) => {
      activityFilters.push({ op: 'eq', args });
      return chain;
    },
    in: (...args: unknown[]) => {
      activityFilters.push({ op: 'in', args });
      return chain;
    },
    order: () => chain,
    or: (...args: unknown[]) => {
      activityFilters.push({ op: 'or', args });
      return chain;
    },
    then: (onFulfilled, onRejected) => activitiesMock().then(onFulfilled, onRejected),
  };
  return chain;
}

function makePaviaChain() {
  const chain: {
    eq: (...args: unknown[]) => typeof chain;
    in: (...args: unknown[]) => typeof chain;
    or: (...args: unknown[]) => typeof chain;
    then: (
      onFulfilled?: ((v: { data: PaviaDailyReadingForReport[]; error: { code?: string; message: string } | null }) => unknown) | null,
      onRejected?: ((e: unknown) => unknown) | null,
    ) => Promise<unknown>;
  } = {
    eq: (...args: unknown[]) => {
      paviaFilters.push({ op: 'eq', args });
      return chain;
    },
    in: (...args: unknown[]) => {
      paviaFilters.push({ op: 'in', args });
      return chain;
    },
    or: (...args: unknown[]) => {
      paviaFilters.push({ op: 'or', args });
      return chain;
    },
    then: (onFulfilled, onRejected) => paviaReadingsMock().then(onFulfilled, onRejected),
  };
  return chain;
}

function makeAssignmentsChain() {
  const chain: {
    eq: () => typeof chain;
    in: () => typeof chain;
    then: (
      onFulfilled?: ((v: { data: Array<{ operator_id: string; schedule_date: string; shift_type_id: string | null }>; error: { message: string } | null }) => unknown) | null,
      onRejected?: ((e: unknown) => unknown) | null,
    ) => Promise<unknown>;
  } = {
    eq: () => chain,
    in: () => chain,
    then: (onFulfilled, onRejected) => assignmentsMock().then(onFulfilled, onRejected),
  };
  return chain;
}

const reportChain = {
  eq: (...args: unknown[]) => {
    reportFilters.push({ op: 'eq', args });
    return reportChain;
  },
  in: (...args: unknown[]) => {
    reportFilters.push({ op: 'in', args });
    return reportChain;
  },
  order: () => reportChain,
  limit: () => reportsMock(),
};

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table === 'daily_activities') {
        return { select: () => makeActivityChain() };
      }
      if (table === 'accomplishment_reports') {
        return { select: () => reportChain };
      }
      if (table === 'pavia_plant_daily_readings') {
        return { select: () => makePaviaChain() };
      }
      if (table === 'schedule_assignments') {
        return { select: () => makeAssignmentsChain() };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

const OP_JP_ID = '11111111-1111-4111-8111-111111111111';
const OP_OTHER_ID = '22222222-2222-4222-8222-222222222222';
const HEAD_ID = '33333333-3333-4333-8333-333333333333';

const OPERATORS = [
  { id: OP_JP_ID, full_name: 'John Paul Valencia', position: 'Plant Operator', department_head_id: HEAD_ID },
  { id: OP_OTHER_ID, full_name: 'Bob Reyes', position: 'Field Technician', department_head_id: HEAD_ID },
];

const HEADS = [
  { id: HEAD_ID, full_name: 'Kevin Vilbar', role: 'manager', job_title: 'Operations Head' },
];

const AREAS = [
  { id: 'area-pl', code: 'PL', name: 'Plant Operations' },
  { id: 'area-fd', code: 'FD', name: 'Field Operations' },
];

function makeActivity(overrides: Partial<DailyActivityRow>): DailyActivityRow {
  return {
    id: 'act-default',
    organization_id: 'org-1',
    activity_date: '2026-12-02',
    logged_by: 'user-op',
    lead_operator_id: OP_JP_ID,
    crew_operator_ids: [],
    shift_type_id: null,
    area_code_id: 'area-pl',
    site_or_well: 'Pavia Plant',
    block_lot: null,
    activity_type: 'backwash',
    pm_task_id: null,
    job_order_id: null,
    status: 'verified',
    started_at: '2026-12-02T01:00:00Z',
    completed_at: '2026-12-02T02:00:00Z',
    gps_lat: null,
    gps_lng: null,
    notes: 'Backwash completed cleanly',
    details: { backwashDurationMin: 60 },
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    signature_data: null,
    verified_by: HEAD_ID,
    verified_at: '2026-12-02T03:00:00Z',
    review_note: null,
    is_sample: false,
    created_at: '2026-12-02T02:00:00Z',
    updated_at: '2026-12-02T02:00:00Z',
    ...overrides,
  };
}

describe('EmployeeAccomplishmentGenerator', () => {
  const originalPrint = window.print;

  beforeEach(() => {
    vi.clearAllMocks();
    activityFilters.length = 0;
    reportFilters.length = 0;
    paviaFilters.length = 0;
    paviaReadingsMock.mockResolvedValue({ data: [], error: null });
    assignmentsMock.mockResolvedValue({ data: [], error: null });
    window.print = vi.fn();
  });

  afterEach(() => {
    window.print = originalPrint;
  });

  it('generates BPEMS-F-002 rows for selected employee (Lead + Crew), filters is_sample=false, and auto-fills signatories', async () => {
    const user = userEvent.setup();
    activitiesMock.mockResolvedValue({
      data: [
        makeActivity({ id: 'act-jp-lead', lead_operator_id: OP_JP_ID, site_or_well: 'Pavia Plant', activity_type: 'backwash' }),
        makeActivity({
          id: 'act-jp-crew',
          lead_operator_id: OP_OTHER_ID,
          crew_operator_ids: [OP_JP_ID],
          site_or_well: 'BAR Phase 2',
          activity_type: 'flushing',
          started_at: '2026-12-02T04:00:00Z',
          completed_at: '2026-12-02T05:00:00Z',
          notes: 'Assisted mainline flushing',
        }),
        makeActivity({
          id: 'act-other-ignored',
          lead_operator_id: OP_OTHER_ID,
          crew_operator_ids: [],
          site_or_well: 'Should Not Appear',
          activity_type: 'leak_repair',
        }),
        makeActivity({
          id: 'act-sample-ignored',
          lead_operator_id: OP_JP_ID,
          site_or_well: 'Sample Only Well',
          is_sample: true,
        }),
      ],
      error: null,
    });
    reportsMock.mockResolvedValue({ data: [], error: null });

    render(
      <EmployeeAccomplishmentGenerator
        orgId="org-1"
        today="2026-12-02"
        userName="Kevin Vilbar"
        userJobTitle="Operations Head"
        operators={OPERATORS}
        heads={HEADS}
        areas={AREAS}
      />,
    );

    expect(screen.getByText(/Select an employee to generate their report/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Employee'), OP_JP_ID);

    await waitFor(() => {
      expect(activitiesMock).toHaveBeenCalledTimes(1);
    });

    expect(activityFilters).toContainEqual({ op: 'eq', args: ['is_sample', false] });
    expect(reportFilters).toContainEqual({ op: 'eq', args: ['is_sample', false] });
    expect(activityFilters).toContainEqual({
      op: 'or',
      args: [`lead_operator_id.eq.${OP_JP_ID},crew_operator_ids.cs.{${OP_JP_ID}}`],
    });

    expect(await screen.findByText(/Generated 2 rows from John Paul Valencia's logged activities on 2026-12-02/i)).toBeInTheDocument();

    expect((screen.getByLabelText('Employee Prepared By') as HTMLInputElement).value).toBe('John Paul Valencia');
    expect((screen.getByLabelText('Employee Designation') as HTMLInputElement).value).toBe('Plant Operator');
    expect((screen.getByLabelText('Employee Checked By') as HTMLInputElement).value).toBe('Kevin Vilbar');
    expect((screen.getByLabelText('Employee Checked By Title') as HTMLInputElement).value).toBe('Operations Head');

    expect(screen.getAllByDisplayValue('Pavia Plant').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByDisplayValue('BAR Phase 2').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Should Not Appear')).not.toBeInTheDocument();
    expect(screen.queryByText('Sample Only Well')).not.toBeInTheDocument();
  });

  it('supports editing Checked By, adding manual rows, and calling window.print', async () => {
    const user = userEvent.setup();
    activitiesMock.mockResolvedValue({
      data: [makeActivity({ id: 'act-1', lead_operator_id: OP_JP_ID, site_or_well: 'Pavia Plant' })],
      error: null,
    });
    reportsMock.mockResolvedValue({ data: [], error: null });

    render(
      <EmployeeAccomplishmentGenerator
        orgId="org-1"
        today="2026-12-02"
        userName="Admin User"
        userJobTitle="Administrator"
        operators={OPERATORS}
        heads={HEADS}
        areas={AREAS}
      />,
    );

    await user.selectOptions(screen.getByLabelText('Employee'), OP_JP_ID);
    await screen.findByText(/Generated 1 row from John Paul Valencia/i);

    const checkedByInput = screen.getByLabelText('Employee Checked By');
    await user.clear(checkedByInput);
    await user.type(checkedByInput, 'Kevin Vilbar');

    await user.click(screen.getByRole('button', { name: '+ Add Row' }));
    expect(screen.getByText('Entry #2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Print \/ Save PDF/i }));
    expect(window.print).toHaveBeenCalledTimes(1);
  });

  it('offers loading an existing saved report or switching back to live logged activities', async () => {
    const user = userEvent.setup();
    activitiesMock.mockResolvedValue({
      data: [makeActivity({ id: 'act-live', lead_operator_id: OP_JP_ID, site_or_well: 'Live Logged Site' })],
      error: null,
    });
    const savedRep: AccomplishmentReportRow = {
      id: 'rep-saved-1',
      organization_id: 'org-1',
      report_date: '2026-12-02',
      shift_type_id: null,
      operator_id: OP_JP_ID,
      submitted_by: 'user-jp',
      assigned_head_id: HEAD_ID,
      prepared_by_name: 'John Paul V.',
      prepared_by_title: 'Senior Operator',
      checked_by_name: 'Kevin Vilbar',
      checked_by_title: 'Project Head',
      status: 'checked',
      entries: [
        {
          id: 'saved-entry-1',
          source_activity_id: null,
          column_id: 'flushing',
          others_specify: '',
          location_project: 'Saved Report Site',
          location_ph: '2',
          location_blk: '4',
          location_lot: '8',
          time_started: '8:00 AM',
          time_finished: '9:00 AM',
          remarks: 'Saved flushing entry',
        },
      ],
      summary_notes: null,
      head_remarks: null,
      submitted_at: '2026-12-02T09:30:00Z',
      checked_by: HEAD_ID,
      checked_at: '2026-12-02T10:00:00Z',
      is_sample: false,
      created_at: '2026-12-02T09:30:00Z',
      updated_at: '2026-12-02T10:00:00Z',
    };
    reportsMock.mockResolvedValue({ data: [savedRep], error: null });

    render(
      <EmployeeAccomplishmentGenerator
        orgId="org-1"
        today="2026-12-02"
        userName="Admin User"
        userJobTitle="Administrator"
        operators={OPERATORS}
        heads={HEADS}
        areas={AREAS}
      />,
    );

    await user.selectOptions(screen.getByLabelText('Employee'), OP_JP_ID);
    await screen.findByText(/already has a saved/i);
    expect(screen.getAllByDisplayValue('Live Logged Site').length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole('button', { name: 'Load Saved Report' }));
    await screen.findByText(/Loaded saved CHECKED report/i);
    expect(screen.getAllByDisplayValue('Saved Report Site').length).toBeGreaterThanOrEqual(1);
    expect((screen.getByLabelText('Employee Checked By') as HTMLInputElement).value).toBe('Kevin Vilbar');

    await user.click(screen.getByRole('button', { name: /Use Logged Activities/i }));
    await screen.findByText(/Generated 1 row from John Paul Valencia/i);
    expect(screen.getAllByDisplayValue('Live Logged Site').length).toBeGreaterThanOrEqual(1);
  });

  it('auto-includes Pavia Plant daily meter readings (PLANT METERS) and clarifier/floc desludging (W.M)', async () => {
    const user = userEvent.setup();
    activitiesMock.mockResolvedValue({ data: [], error: null });
    reportsMock.mockResolvedValue({ data: [], error: null });
    paviaReadingsMock.mockResolvedValue({
      data: [
        {
          id: 'pv-1',
          reading_date: '2026-12-02',
          reading_time: '08:00:00',
          power_meter_kwh: 12500,
          intake_raw_m3: 9000,
          pre_mmf_m3: 8850,
          post_bf_product_m3: 8700,
          distribution_m3: 8650,
          free_water_m3: 40,
          clarifier_desludging: { clarifier1Runs: 2, clarifier2Runs: 1 },
          logged_by_operator_id: OP_JP_ID,
          notes: 'Morning check',
        },
      ],
      error: null,
    });

    render(
      <EmployeeAccomplishmentGenerator
        orgId="org-1"
        today="2026-12-02"
        userName="Kevin Vilbar"
        userJobTitle="Operations Head"
        operators={OPERATORS}
        heads={HEADS}
        areas={AREAS}
      />,
    );

    await user.selectOptions(screen.getByLabelText('Employee'), OP_JP_ID);

    expect(await screen.findByText(/Generated 2 rows from John Paul Valencia/i)).toBeInTheDocument();
    expect(paviaFilters).toContainEqual({ op: 'eq', args: ['logged_by_operator_id', OP_JP_ID] });
    expect(screen.getAllByDisplayValue('PLANT METERS').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByDisplayValue('W.M').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Pavia Plant Daily Meter Reading/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Clarifier \/ Floc Desludging \(Daily total\)/i).length).toBeGreaterThanOrEqual(1);
  });

  it('surfaces a warning banner when Pavia Plant readings fail at runtime while keeping activity rows', async () => {
    const user = userEvent.setup();
    activitiesMock.mockResolvedValue({
      data: [makeActivity({ id: 'act-runtime', notes: 'Valve check' })],
      error: null,
    });
    reportsMock.mockResolvedValue({ data: [], error: null });
    paviaReadingsMock.mockResolvedValue({
      data: [],
      error: { message: 'connection timeout' },
    });

    render(
      <EmployeeAccomplishmentGenerator
        orgId="org-1"
        today="2026-12-02"
        userName="Kevin Vilbar"
        userJobTitle="Operations Head"
        operators={OPERATORS}
        heads={HEADS}
        areas={AREAS}
      />,
    );

    await user.selectOptions(screen.getByLabelText('Employee'), OP_JP_ID);

    expect(
      await screen.findByText(/Pavia Plant readings could not be loaded \(connection timeout\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Generated 1 row from John Paul Valencia/i)).toBeInTheDocument();
  });

  it('degrades silently without a warning banner when pavia_plant_daily_readings table does not exist (42P01)', async () => {
    const user = userEvent.setup();
    activitiesMock.mockResolvedValue({
      data: [makeActivity({ id: 'act-missing-tbl', notes: 'Routine patrol' })],
      error: null,
    });
    reportsMock.mockResolvedValue({ data: [], error: null });
    paviaReadingsMock.mockResolvedValue({
      data: [],
      error: { code: '42P01', message: 'relation "public.pavia_plant_daily_readings" does not exist' },
    });

    render(
      <EmployeeAccomplishmentGenerator
        orgId="org-1"
        today="2026-12-02"
        userName="Kevin Vilbar"
        userJobTitle="Operations Head"
        operators={OPERATORS}
        heads={HEADS}
        areas={AREAS}
      />,
    );

    await user.selectOptions(screen.getByLabelText('Employee'), OP_JP_ID);

    await screen.findByText(/Generated 1 row from John Paul Valencia/i);
    expect(screen.queryByText(/Pavia Plant readings could not be loaded/i)).not.toBeInTheDocument();
  });

  it('merges overnight 10 PM – 7 AM activities into one report with APRIL 10–11, 2026 (10:00 PM – 7:00 AM) header and includes 11:40 PM early-in for 12 AM – 8 AM shift', async () => {
    const user = userEvent.setup();
    const shifts = [
      { id: 'sh-night', code: 'NS', description: 'Night Shift', start_time: '22:00:00', end_time: '07:00:00', is_off: false },
      { id: 'sh-gy', code: 'GY', description: 'Graveyard 12AM-8AM', start_time: null, end_time: null, is_off: false },
    ];
    assignmentsMock.mockResolvedValue({
      data: [{ operator_id: OP_JP_ID, schedule_date: '2026-04-10', shift_type_id: 'sh-night' }],
      error: null,
    });
    reportsMock.mockResolvedValue({ data: [], error: null });
    activitiesMock.mockResolvedValue({
      data: [
        makeActivity({
          id: 'act-night-post',
          activity_date: '2026-04-11',
          site_or_well: 'Pavia Post-Midnight',
          started_at: '2026-04-10T22:15:00Z', // 6:15 AM Apr 11 Manila
          completed_at: '2026-04-10T22:30:00Z',
        }),
        makeActivity({
          id: 'act-night-pre',
          activity_date: '2026-04-10',
          site_or_well: 'Pavia Pre-Midnight',
          started_at: '2026-04-10T14:20:00Z', // 10:20 PM Apr 10 Manila
          completed_at: '2026-04-10T14:35:00Z',
        }),
      ],
      error: null,
    });

    render(
      <EmployeeAccomplishmentGenerator
        orgId="org-1"
        today="2026-04-10"
        userName="Kevin Vilbar"
        userJobTitle="Operations Head"
        operators={OPERATORS}
        heads={HEADS}
        shifts={shifts}
        areas={AREAS}
      />,
    );

    await user.selectOptions(screen.getByLabelText('Employee'), OP_JP_ID);

    expect(await screen.findByText(/Generated 2 rows from John Paul Valencia/i)).toBeInTheDocument();
    expect(screen.getByText('APRIL 10–11, 2026 (10:00 PM – 7:00 AM)')).toBeInTheDocument();
    expect(screen.getAllByDisplayValue('Pavia Pre-Midnight').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByDisplayValue('Pavia Post-Midnight').length).toBeGreaterThanOrEqual(1);

    // Switch to Apr 11 + 12 AM – 8 AM shift (parsed from description) and verify 11:40 PM early-in is captured
    activitiesMock.mockResolvedValue({
      data: [
        makeActivity({
          id: 'act-early-in',
          activity_date: '2026-04-10',
          site_or_well: 'Early Handover Site',
          started_at: '2026-04-10T15:40:00Z', // 11:40 PM Apr 10 Manila
          completed_at: '2026-04-10T15:50:00Z',
        }),
        makeActivity({
          id: 'act-gy-main',
          activity_date: '2026-04-11',
          site_or_well: 'Graveyard Patrol Site',
          started_at: '2026-04-10T17:15:00Z', // 1:15 AM Apr 11 Manila
          completed_at: '2026-04-10T17:30:00Z',
        }),
      ],
      error: null,
    });
    assignmentsMock.mockResolvedValue({
      data: [{ operator_id: OP_JP_ID, schedule_date: '2026-04-11', shift_type_id: 'sh-gy' }],
      error: null,
    });

    const dateInput = screen.getByLabelText('Employee report date');
    fireEvent.change(dateInput, { target: { value: '2026-04-11' } });

    expect((await screen.findAllByDisplayValue('Early Handover Site')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByDisplayValue('Graveyard Patrol Site').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/GY · 12:00 AM – 8:00 AM \(2026-04-11, incl\. -60m \/ \+90m grace\)/i)).toBeInTheDocument();
  });
});
