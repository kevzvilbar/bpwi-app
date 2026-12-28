import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PmCompleteModal, { type PmCompleteModalTask } from '@/components/PmCompleteModal';
import ActivityLoggerModal, {
  type LoggerArea,
  type LoggerAssignment,
  type LoggerOperator,
  type LoggerShift,
} from '@/components/ActivityLoggerModal';
import type { DailyActivityRow, LinkedPmTask } from '@/lib/activity-types';

const activityInsertPayloads: Array<Record<string, unknown>> = [];
const pmUpdatePayloads: Array<Record<string, unknown>> = [];
const activityInsertSingleMock = vi.fn();
const pmUpdateMock = vi.fn();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table === 'daily_activities') {
        return {
          insert: (payload: Record<string, unknown>) => {
            activityInsertPayloads.push(payload);
            return { select: () => ({ single: activityInsertSingleMock }) };
          },
        };
      }
      if (table === 'pm_tasks') {
        return {
          update: (payload: Record<string, unknown>) => {
            pmUpdatePayloads.push(payload);
            return { eq: pmUpdateMock };
          },
        };
      }
      return {
        select: () => ({ eq: () => Promise.resolve({ data: [], error: null }) }),
      };
    },
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ data: null, error: null }),
        remove: vi.fn().mockResolvedValue({ data: null, error: null }),
      }),
    },
  }),
}));

vi.mock('@/lib/offline-queue', () => ({
  buildActivityDraftKey: () => '',
  loadActivityDraft: vi.fn().mockResolvedValue(null),
  saveActivityDraft: vi.fn().mockResolvedValue(undefined),
  deleteActivityDraft: vi.fn().mockResolvedValue(undefined),
  deleteOfflinePhotoBlobs: vi.fn().mockResolvedValue(undefined),
  getOfflinePhotoBlob: vi.fn().mockResolvedValue(null),
  saveOfflinePhotoBlob: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/components/ActivityMediaCapture', () => ({
  default: ({
    onGpsChange,
  }: {
    onGpsChange: (fix: { lat: number; lng: number; accuracyM: number; source: 'gps' }) => void;
  }) => (
    <button
      type="button"
      onClick={() => onGpsChange({ lat: 10.7202, lng: 122.5621, accuracyM: 8, source: 'gps' })}
    >
      Test attach GPS
    </button>
  ),
}));

const OPERATORS: LoggerOperator[] = [
  { id: 'op-1', full_name: 'Ana Reyes', position: 'Plant Operator', default_station: 'PL' },
  { id: 'op-2', full_name: 'Bob Cruz', position: 'Field Technician', default_station: 'PL' },
  { id: 'op-3', full_name: 'Carlo Lim', position: 'Maintenance Tech', default_station: 'FD' },
];

const AREAS: LoggerArea[] = [
  { id: 'area-pl', code: 'PL', name: 'Plant Operations', category: 'station', sub_sites: ['Pavia Plant'] },
];

const SHIFTS: LoggerShift[] = [
  { id: 'shift-day', code: 'D1', description: 'Day Shift', is_off: false },
];

const ASSIGNMENTS: LoggerAssignment[] = [
  { operator_id: 'op-1', shift_type_id: 'shift-day', area_code_id: 'area-pl' },
  { operator_id: 'op-2', shift_type_id: 'shift-day', area_code_id: 'area-pl' },
  { operator_id: 'op-3', shift_type_id: 'shift-day', area_code_id: 'area-pl' },
];

const MULTI_PM: LinkedPmTask = {
  id: 'pm-multi',
  title: 'Booster Pump Inspection',
  activity_type: 'pump_monitoring',
  locations: ['Pavia Plant'],
  assigned_operator_ids: ['op-1', 'op-2'],
};

function makeSavedRow(overrides: Partial<DailyActivityRow> = {}): DailyActivityRow {
  return {
    id: 'act-pm-1',
    organization_id: 'org-1',
    activity_date: '2026-12-13',
    logged_by: 'user-1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: 'shift-day',
    area_code_id: 'area-pl',
    activity_type: 'pump_monitoring',
    site_or_well: 'Pavia Plant',
    block_lot: null,
    pm_task_id: 'pm-multi',
    job_order_id: null,
    started_at: null,
    completed_at: '2026-12-13T02:00:00.000Z',
    notes: null,
    details: {},
    photo_urls: [],
    photo_storage_paths: [],
    gps_lat: 10.7202,
    gps_lng: 122.5621,
    status: 'submitted',
    is_sample: false,
    photo_hold: false,
    verified_by: null,
    verified_at: null,
    review_note: null,
    photos_expires_at: null,
    photos_purged_at: null,
    created_at: '2026-12-13T02:00:00.000Z',
    updated_at: '2026-12-13T02:00:00.000Z',
    ...overrides,
  };
}

describe('PM completion opt-in co-operator attribution', () => {
  beforeEach(() => {
    // Scenarios are dated 2026-12-13; pin "today" to it so the late-entry limit does not apply.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-13T12:00:00+08:00'));
    activityInsertPayloads.length = 0;
    pmUpdatePayloads.length = 0;
    activityInsertSingleMock.mockReset();
    pmUpdateMock.mockReset();
    activityInsertSingleMock.mockResolvedValue({ data: makeSavedRow(), error: null });
    pmUpdateMock.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('auto-drops planned teammates on PM-linked Activity Logger and credits only the actor when submitted solo', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();

    render(
      <ActivityLoggerModal
        open
        onClose={vi.fn()}
        onSaved={onSaved}
        orgId="org-1"
        userId="user-op1"
        role="operator"
        operatorId="op-1"
        date="2026-12-13"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        linkedPmTask={MULTI_PM}
      />,
    );

    expect(screen.getByText(/Planned teammates for this PM \(0\/1 tagged\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Tag Co-Operators \/ Crew \(0 tagged/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: /Log Activity & Complete PM/i }));

    await waitFor(() => expect(activityInsertSingleMock).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      lead_operator_id: 'op-1',
      crew_operator_ids: [],
      pm_task_id: 'pm-multi',
    });
    expect(pmUpdatePayloads[0]).toMatchObject({
      status: 'done',
      completed_by_operator_ids: ['op-1'],
    });
  });

  it('lets an operator 1-tap Tag all planned teammates on PM-linked Activity Logger', async () => {
    const user = userEvent.setup();

    render(
      <ActivityLoggerModal
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        orgId="org-1"
        userId="user-op1"
        role="operator"
        operatorId="op-1"
        date="2026-12-13"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        linkedPmTask={MULTI_PM}
      />,
    );

    await user.click(screen.getByRole('button', { name: /\+ Tag all planned \(\+1\)/i }));
    expect(screen.getByText(/Tag Co-Operators \/ Crew \(1 tagged/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: /Log Activity & Complete PM/i }));

    await waitFor(() => expect(activityInsertSingleMock).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      lead_operator_id: 'op-1',
      crew_operator_ids: ['op-2'],
    });
    expect(pmUpdatePayloads[0]).toMatchObject({
      completed_by_operator_ids: ['op-1', 'op-2'],
    });
  });

  it('starts empty for a Supervisor on a multi-assignee PM, requires explicit performer pick, and supports 1-tap Select all planned', async () => {
    const user = userEvent.setup();

    render(
      <ActivityLoggerModal
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        orgId="org-1"
        userId="user-mgr"
        role="manager"
        operatorId={null}
        date="2026-12-13"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        linkedPmTask={MULTI_PM}
      />,
    );

    expect(screen.getByText(/Planned for this PM \(2 — confirm who performed\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: /Log Activity & Complete PM/i }));

    expect(
      screen.getByText(/Select the Lead Operator or at least one crew member who actually performed this PM task/i),
    ).toBeInTheDocument();
    expect(activityInsertSingleMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /\+ Select all planned \(2\)/i }));
    await user.click(screen.getByRole('button', { name: /Log Activity & Complete PM/i }));

    await waitFor(() => expect(activityInsertSingleMock).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      lead_operator_id: 'op-1',
      crew_operator_ids: ['op-2'],
    });
  });

  it('defaults PmCompleteModal to solo for operators with 1-tap Select all planned and Only me (solo) controls', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const task: PmCompleteModalTask = {
      id: 'pm-1',
      title: 'MMF Valve Servicing',
      locations: ['Pavia Plant'],
      scheduled_date: '2026-12-13',
      status: 'planned',
      assigned_operator_ids: ['op-1', 'op-2'],
      completed_by_operator_ids: [],
      remarks: null,
    };

    render(
      <PmCompleteModal
        open
        mode="complete"
        task={task}
        operators={OPERATORS}
        currentOperatorId="op-1"
        requireCurrentOperator
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText(/Crediting \(1\):/i)).toBeInTheDocument();
    expect(screen.getByText('Not credited')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /\+ Select all planned \(2\)/i }));
    expect(screen.getByText(/Crediting \(2\):/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Only me \(solo\)/i }));
    expect(screen.getByText(/Crediting \(1\):/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Confirm Done/i }));
    expect(onConfirm).toHaveBeenCalledWith({ completedByIds: ['op-1'], remarks: null });
  });

  it('starts PmCompleteModal empty for supervisors on 2+ assignees and pre-selects on 1 assignee', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const multiTask: PmCompleteModalTask = {
      id: 'pm-2',
      title: 'Tank Inspection',
      locations: ['Pavia Plant'],
      scheduled_date: '2026-12-13',
      status: 'planned',
      assigned_operator_ids: ['op-1', 'op-2'],
      completed_by_operator_ids: [],
      remarks: null,
    };

    const { rerender } = render(
      <PmCompleteModal
        open
        mode="complete"
        task={multiTask}
        operators={OPERATORS}
        currentOperatorId={null}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText(/Select at least one operator who performed this task/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm Done/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /\+ Select all planned \(2\)/i }));
    expect(screen.getByRole('button', { name: /Confirm Done/i })).toBeEnabled();

    const singleTask: PmCompleteModalTask = {
      ...multiTask,
      id: 'pm-3',
      assigned_operator_ids: ['op-2'],
    };
    rerender(
      <PmCompleteModal
        open
        mode="complete"
        task={singleTask}
        operators={OPERATORS}
        currentOperatorId={null}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );
    expect(screen.getByText(/Crediting \(1\):/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Confirm Done/i })).toBeEnabled();
  });
});
