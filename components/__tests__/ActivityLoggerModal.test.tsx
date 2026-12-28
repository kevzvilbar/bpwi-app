import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ActivityLoggerModal, {
  type LoggerArea,
  type LoggerAssignment,
  type LoggerOperator,
  type LoggerShift,
} from '@/components/ActivityLoggerModal';
import ChemicalDosingFields from '@/components/ChemicalDosingFields';
import { INITIAL_ACTIVITY_DETAIL_FIELDS, type ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import * as offlineQueue from '@/lib/offline-queue';
import type { DailyActivityRow, LinkedJobOrder, LinkedPmTask } from '@/lib/activity-types';

type InsertResult = Promise<{ data: DailyActivityRow | null; error: { message: string } | null }>;
type PmLocationInsertResult = Promise<{
  data: { id: string; name: string; sort_order: number } | null;
  error: { code?: string; message: string } | null;
}>;
type UpdateResult = Promise<{ error: { message: string } | null }>;

const rpc = vi.fn();
const activityInsertSingleMock = vi.fn<() => InsertResult>();
const activityInsertPayloads: Record<string, unknown>[] = [];
const pmLocationInsertSingleMock = vi.fn<() => PmLocationInsertResult>();
const pmLocationInsertPayloads: Record<string, unknown>[] = [];
const pmUpdateEqMock = vi.fn<(col: string, val: string) => UpdateResult>();
const pmUpdateMock = vi.fn((_values: Record<string, unknown>) => ({
  eq: (col:string, id:string) => ({eq: () => ({select:()=>pmUpdateEqMock(col,id)})}),
}));
const joUpdateEqMock = vi.fn<(col: string, val: string) => UpdateResult>();
const joUpdateMock = vi.fn((_values: Record<string, unknown>) => ({
  eq: joUpdateEqMock,
}));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    rpc,
    from: (table: string) => {
      if (table === 'daily_activities') {
        return {
          insert: (payload: Record<string, unknown>) => {
            activityInsertPayloads.push(payload);
            return {
              select: (_cols: string) => ({
                single: activityInsertSingleMock,
              }),
            };
          },
        };
      }
      if (table === 'pm_tasks') {
        return {
          update: pmUpdateMock,
        };
      }
      if (table === 'job_orders') {
        return {
          update: joUpdateMock,
        };
      }
      if (table === 'pm_locations') {
        return {
          insert: (payload: Record<string, unknown>) => {
            pmLocationInsertPayloads.push(payload);
            return {
              select: (_cols: string) => ({
                single: pmLocationInsertSingleMock,
              }),
            };
          },
        };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

vi.mock('@/components/ActivityMediaCapture', () => ({
  default: ({ onGpsChange }: { onGpsChange: (fix: Record<string, unknown>) => void }) => (
    <>
      <button type="button" onClick={() => onGpsChange({ lat: 14.5995, lng: 120.9842, accuracyM: 5, source: 'gps' })}>
        Test attach GPS
      </button>
      <button type="button" onClick={() => onGpsChange({ lat: null, lng: null, accuracyM: null, source: null })}>
        Test clear GPS
      </button>
    </>
  ),
}));

const OPERATORS: LoggerOperator[] = [
  { id: 'op-1', full_name: 'Alice Santos', position: 'Senior Operator' },
  { id: 'op-2', full_name: 'Bob Reyes', position: 'Operator' },
];

const AREAS: LoggerArea[] = [
  { id: 'area-pl', code: 'PL', name: 'Main Plant', category: 'station', sub_sites: ['Well 1'] },
];

const SHIFTS: LoggerShift[] = [
  { id: 'shift-day', code: 'D1', description: 'Day Shift', is_off: false },
];

const ASSIGNMENTS: LoggerAssignment[] = [
  { operator_id: 'op-1', shift_type_id: 'shift-day', area_code_id: 'area-pl' },
];

const LINKED_PM: LinkedPmTask = {
  id: 'pm-1',
  title: 'Pump Pressure Check',
  activity_type: 'pump_monitoring',
  locations: ['PL'],
  assigned_operator_ids: ['op-1'],
};

const LINKED_JO: LinkedJobOrder = {
  id: 'jo-1',
  jo_number: 'JO-2026-001',
  title: 'Check Mainline Valve',
  activity_type: 'pump_monitoring',
  area_code_id: 'area-pl',
  assigned_operator_ids: ['op-1'],
};

function makeSavedRow(overrides: Partial<DailyActivityRow> = {}): DailyActivityRow {
  return {
    id: 'act-1',
    organization_id: 'org-1',
    activity_date: '2026-04-10',
    logged_by: 'user-1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: 'shift-day',
    area_code_id: 'area-pl',
    site_or_well: null,
    block_lot: null,
    activity_type: 'pump_monitoring',
    pm_task_id: null,
    status: 'submitted',
    started_at: null,
    completed_at: '2026-04-10T08:00:00+08:00',
    gps_lat: null,
    gps_lng: null,
    notes: null,
    details: {},
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    is_sample: false,
    created_at: '2026-04-10T08:00:00Z',
    updated_at: '2026-04-10T08:00:00Z',
    ...overrides,
  };
}

describe('ActivityLoggerModal', () => {
  const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');

  beforeEach(() => {
    vi.clearAllMocks();
    // The scenarios log on 2026-04-10; pin "today" to it so the late-entry limit does not apply.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-04-10T12:00:00+08:00'));
    activityInsertPayloads.length = 0;
    pmLocationInsertPayloads.length = 0;
    pmUpdateEqMock.mockResolvedValue({ error: null });
    joUpdateEqMock.mockResolvedValue({ error: null });
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalOnLineDescriptor) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalOnLineDescriptor);
    } else {
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        value: true,
      });
    }
  });

  function renderOutage(role: string) {
    const onClose = vi.fn(), onTimeCorrected = vi.fn(), onSaved = vi.fn();
    render(<ActivityLoggerModal open onClose={onClose} onSaved={onSaved} onTimeCorrected={onTimeCorrected}
      orgId="org-1" userId="user-1" role={role} operatorId="op-1" date="2026-04-10"
      operators={OPERATORS} areas={AREAS} shifts={SHIFTS} assignments={ASSIGNMENTS}
      editingActivity={makeSavedRow({ activity_type: 'facility_outage' })} />);
    return { onClose, onTimeCorrected, onSaved };
  }

  it('corrects an outage through the admin RPC separately from normal edits', async () => {
    rpc.mockResolvedValue({ error: null });
    const { onClose, onTimeCorrected, onSaved } = renderOutage('admin');
    fireEvent.click(await screen.findByText('Change date'));
    fireEvent.change(screen.getByLabelText(/^Date /), { target: { value: '2026-04-09' } });
    fireEvent.change(screen.getByLabelText(/^Reason/), { target: { value: 'Wrong day' } });
    fireEvent.click(screen.getByText('Save correction'));
    await waitFor(() => expect(onTimeCorrected).toHaveBeenCalledWith('2026-04-09'));
    expect(rpc).toHaveBeenCalledWith('correct_activity_time', expect.objectContaining({
      p_activity_id: 'act-1', p_date: '2026-04-09', p_reason: 'Wrong day',
    }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('keeps the date locked for the operator who logged an outage', async () => {
    renderOutage('operator');
    expect(await screen.findByLabelText(/Date it happened/)).toBeDisabled();
    expect(screen.queryByText('Change date')).toBeNull();
  });

  it('opens a restoration for the affected site with no shutdown completion field', async () => {
    render(<ActivityLoggerModal open onClose={vi.fn()} onSaved={vi.fn()} orgId="org-1" userId="user-1"
      role="operator" operatorId="op-1" date="2026-04-10" initialSiteOrWell="Well 1" initialActivityType="facility_outage"
      operators={OPERATORS} areas={AREAS} shifts={SHIFTS} assignments={ASSIGNMENTS}
      restoring={{ site: 'Well 1', state: 'shutdown', since: '2026-04-09T23:00:00+08:00', activityId: 'a', cause: '' }} />);
    expect(await screen.findByLabelText(/Restoration time/)).toBeRequired();
    expect(screen.getByDisplayValue('Well 1')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Completion Time/)).toBeNull();
  });

  it('keeps a standalone repair marked ongoing when editing its visit', async () => {
    render(<ActivityLoggerModal open onClose={vi.fn()} onSaved={vi.fn()} orgId="org-1" userId="user-1"
      role="operator" operatorId="op-1" date="2026-04-10" operators={OPERATORS} areas={AREAS} shifts={SHIFTS}
      assignments={ASSIGNMENTS} editingActivity={makeSavedRow({ activity_type: 'equipment_repair', details: { workOngoing: true } })} />);
    const check = await screen.findByRole('checkbox', { name: /Work ongoing/ });
    expect(check).toBeChecked();
    expect(screen.getByLabelText(/Visit end time/)).not.toBeRequired();
    fireEvent.click(check);
    expect(screen.getByLabelText(/Completion Time/)).toBeInTheDocument();
  });

  async function selectLocation(user: ReturnType<typeof userEvent.setup>, name = 'Well 1') {
    const input = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.clear(input);
    await user.type(input, name);
    const opt = await screen.findByRole('option', { name: new RegExp(`^${name}`, 'i') });
    await user.click(opt);
  }

  it('submits daily_activities insert with is_sample: false for an operator', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const onClose = vi.fn();
    activityInsertSingleMock.mockResolvedValue({ data: makeSavedRow({ is_sample: false }), error: null });

    render(
      <ActivityLoggerModal
        open
        onClose={onClose}
        onSaved={onSaved}
        orgId="org-1"
        userId="user-op"
        role="operator"
        operatorId="op-1"
        date="2026-04-10"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        sampleOnly={false}
      />,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /Log as sample/i })).not.toBeInTheDocument();

    await selectLocation(user, 'Well 1');
    await user.type(screen.getByLabelText(/Field Notes \/ Observations/i), 'Routine pump check');
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => {
      expect(activityInsertSingleMock).toHaveBeenCalledTimes(1);
    });
    expect(activityInsertPayloads[0]).toMatchObject({
      organization_id: 'org-1',
      activity_date: '2026-04-10',
      logged_by: 'user-op',
      lead_operator_id: 'op-1',
      site_or_well: 'Well 1',
      activity_type: 'pump_monitoring',
      notes: 'Routine pump check',
      is_sample: false,
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('locks and checks sample checkbox when sampleOnly is true and submits is_sample: true without updating pm_tasks or job_orders', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const onClose = vi.fn();
    activityInsertSingleMock.mockResolvedValue({ data: makeSavedRow({ is_sample: true }), error: null });

    render(
      <ActivityLoggerModal
        open
        onClose={onClose}
        onSaved={onSaved}
        orgId="org-1"
        userId="user-mgr"
        role="manager"
        operatorId={null}
        date="2026-04-10"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        linkedPmTask={LINKED_PM}
        linkedJobOrder={LINKED_JO}
        canLogSample
        sampleOnly
      />,
    );

    const sampleCheckbox = screen.getByRole('checkbox', {
      name: /Log as sample \(auto-deletes in 24h\)/i,
    });
    expect(sampleCheckbox).toBeChecked();
    expect(sampleCheckbox).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: /Log Activity & Complete PM/i }));

    await waitFor(() => {
      expect(activityInsertSingleMock).toHaveBeenCalledTimes(1);
    });
    expect(activityInsertPayloads[0]).toMatchObject({
      organization_id: 'org-1',
      logged_by: 'user-mgr',
      pm_task_id: 'pm-1',
      job_order_id: 'jo-1',
      is_sample: true,
    });
    expect(pmUpdateMock).not.toHaveBeenCalled();
    expect(joUpdateMock).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('queues offline submission via onQueuedOffline when navigator.onLine is false', async () => {
    const user = userEvent.setup();
    const onQueuedOffline = vi.fn();
    const onSaved = vi.fn();
    const onClose = vi.fn();

    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    render(
      <ActivityLoggerModal
        open
        onClose={onClose}
        onSaved={onSaved}
        onQueuedOffline={onQueuedOffline}
        orgId="org-1"
        userId="user-op"
        role="operator"
        operatorId="op-1"
        date="2026-04-10"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        sampleOnly={false}
      />,
    );

    await selectLocation(user, 'Well 1');
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => {
      expect(onQueuedOffline).toHaveBeenCalledTimes(1);
    });
    expect(onQueuedOffline).toHaveBeenCalledWith(
      expect.objectContaining({
        organization_id: 'org-1',
        activity_date: '2026-04-10',
        is_sample: false,
      }),
      { editingId: null, expectedUpdatedAt: null },
    );
    expect(activityInsertSingleMock).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ organization_id: 'org-1' }),
      { offline: true },
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes immediately on clean backdrop click, and prompts discard confirmation when dirty', async () => {
    const user = userEvent.setup();
    const cleanOnClose = vi.fn();

    const { unmount } = render(
      <ActivityLoggerModal
        open
        onClose={cleanOnClose}
        onSaved={vi.fn()}
        orgId="org-1"
        userId="user-op"
        role="operator"
        operatorId="op-1"
        date="2026-04-10"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        sampleOnly={false}
      />,
    );

    await user.click(screen.getByRole('dialog'));
    expect(cleanOnClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Discard unsaved activity log\?/i)).not.toBeInTheDocument();
    unmount();

    const dirtyOnClose = vi.fn();
    render(
      <ActivityLoggerModal
        open
        onClose={dirtyOnClose}
        onSaved={vi.fn()}
        orgId="org-1"
        userId="user-op"
        role="operator"
        operatorId="op-1"
        date="2026-04-10"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        sampleOnly={false}
      />,
    );

    await user.type(screen.getByLabelText(/Field Notes \/ Observations/i), 'Unsaved field note');
    await user.click(screen.getByRole('dialog'));

    expect(dirtyOnClose).not.toHaveBeenCalled();
    expect(screen.getByText('Discard unsaved activity log?')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Keep Editing' }));
    expect(screen.queryByText('Discard unsaved activity log?')).not.toBeInTheDocument();
    expect(dirtyOnClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('dialog'));
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(dirtyOnClose).toHaveBeenCalledTimes(1);
  });

  it('passes pmUpdateFailed and linkedWarning when linked PM update fails after insert', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const onClose = vi.fn();
    activityInsertSingleMock.mockResolvedValue({ data: makeSavedRow({ pm_task_id: 'pm-1' }), error: null });
    pmUpdateEqMock.mockResolvedValueOnce({ error: { message: 'PM RLS denied' } });

    render(
      <ActivityLoggerModal
        open
        onClose={onClose}
        onSaved={onSaved}
        orgId="org-1"
        userId="user-op"
        role="operator"
        operatorId="op-1"
        date="2026-04-10"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        linkedPmTask={LINKED_PM}
        sampleOnly={false}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: /Log Activity & Complete PM/i }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
    expect(onSaved).toHaveBeenCalledWith(
      expect.objectContaining({ pm_task_id: 'pm-1' }),
      expect.objectContaining({
        pmUpdateFailed: true,
        linkedWarning: expect.stringContaining('PM RLS denied'),
      }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  const loggerProps = {
    open: true,
    orgId: 'org-1',
    userId: 'user-op',
    role: 'operator',
    operatorId: 'op-1',
    date: '2026-04-10',
    operators: OPERATORS,
    areas: AREAS,
    shifts: SHIFTS,
    assignments: ASSIGNMENTS,
    sampleOnly: false,
  };

  it('keeps tank refill and purchase quantities separate when switching fuel actions', async () => {
    const user = userEvent.setup();
    render(<ActivityLoggerModal {...loggerProps} onClose={vi.fn()} onSaved={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'group:fuel');
    await user.click(within(screen.getByRole('dialog', {name:'Genset Fuel'})).getByText('Purchase'));
    await user.type(screen.getByLabelText(/Liters Purchased/), '50');
    const transaction = screen.getByLabelText('Fuel transaction');
    await user.selectOptions(transaction,'genset_fuel_refill');
    expect(screen.getByLabelText(/Liters Refilled/)).toHaveValue(null);
    await user.type(screen.getByLabelText(/Liters Refilled/), '12');
    await user.selectOptions(transaction,'genset_fuel_purchase');
    expect(screen.getByLabelText(/Liters Purchased/)).toHaveValue(50);
    await user.selectOptions(transaction,'genset_fuel_refill');
    expect(screen.getByLabelText(/Liters Refilled/)).toHaveValue(12);
    expect(activityInsertPayloads).toHaveLength(0);
    await user.selectOptions(transaction, 'genset_fuel_purchase');
    await selectLocation(user);
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    activityInsertSingleMock.mockResolvedValue({ data: makeSavedRow({ activity_type: 'genset_fuel_purchase' }), error: null });
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    await waitFor(() => expect(activityInsertPayloads).toHaveLength(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'genset_fuel_purchase',
      details: { litersPurchased: 50 },
    });
    expect(activityInsertPayloads[0].details).not.toHaveProperty('litersAdded');
  });

  it.each(['TypeError: Failed to fetch', 'TypeError: Load failed'])(
    'queues under the same id as the first attempt when the response is lost (%s)',
    async (message) => {
      const user = userEvent.setup();
      const onQueuedOffline = vi.fn();
      activityInsertSingleMock.mockResolvedValue({ data: null, error: { message } });

      render(<ActivityLoggerModal {...loggerProps} onClose={vi.fn()} onSaved={vi.fn()} onQueuedOffline={onQueuedOffline} />);
      await selectLocation(user, 'Well 1');
      await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
      await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

      await waitFor(() => expect(onQueuedOffline).toHaveBeenCalledTimes(1));
      expect(activityInsertPayloads[0].id).toEqual(expect.any(String));
      expect(onQueuedOffline.mock.calls[0][0].id).toBe(activityInsertPayloads[0].id);
    },
  );

  it('reuses the id when the user submits again after an error', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock
      .mockResolvedValueOnce({ data: null, error: { message: 'Service unavailable' } })
      .mockResolvedValueOnce({ data: makeSavedRow(), error: null });

    render(<ActivityLoggerModal {...loggerProps} onClose={vi.fn()} onSaved={onSaved} />);
    await selectLocation(user, 'Well 1');
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    await screen.findByText(/Service unavailable/);
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[1].id).toBe(activityInsertPayloads[0].id);
  });

  it('blocks an incomplete chlorine refill, omits dosing pump fields, and saves drum readings', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({ data: makeSavedRow({ activity_type: 'chlorine_refill' }), error: null });

    render(<ActivityLoggerModal {...loggerProps} onClose={vi.fn()} onSaved={onSaved} />);
    await selectLocation(user, 'Well 1');
    await user.selectOptions(screen.getByLabelText(/Activity Type/i), 'chlorine_refill');
    expect(screen.queryByLabelText(/Pump stroke/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Pump speed/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/New stroke/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/New speed/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/before refilling/);
    expect(activityInsertSingleMock).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Drum level before/i), '15');
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Select the chlorine chemical type/i);
    expect(activityInsertSingleMock).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText(/Chlorine type/i), 'Sodium Hypochlorite 12.5% (liquid)');
    expect((screen.getByRole('option', { name: 'Kilograms (kg)' }) as HTMLOptionElement).disabled).toBe(true);
    await user.type(screen.getByLabelText(/Chlorine added/i), '4.25');
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'chlorine_refill',
      details: { drumLevelBefore: 15, amountAdded: 4.25, amountUnit: 'L' },
    });
    expect(activityInsertPayloads[0]?.details).not.toHaveProperty('pumpStrokePct');
    expect(activityInsertPayloads[0]?.details).not.toHaveProperty('pumpSpeedPct');
    expect(activityInsertPayloads[0]?.details).not.toHaveProperty('newPumpStrokePct');
    expect(activityInsertPayloads[0]?.details).not.toHaveProperty('newPumpSpeedPct');
  });

  it('requires GPS before a new log can be saved or queued offline', async () => {
    const user = userEvent.setup();
    const onQueuedOffline = vi.fn();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });

    render(<ActivityLoggerModal {...loggerProps} onClose={vi.fn()} onSaved={vi.fn()} onQueuedOffline={onQueuedOffline} />);
    await selectLocation(user, 'Well 1');
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/GPS location is required/);
    expect(onQueuedOffline).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    await waitFor(() => expect(onQueuedOffline).toHaveBeenCalledTimes(1));
    expect(onQueuedOffline.mock.calls[0][0]).toMatchObject({
      gps_lat: 14.5995,
      gps_lng: 120.9842,
      created_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
  });

  it('passes editingId and expectedUpdatedAt when queuing an edited activity offline', async () => {
    const user = userEvent.setup();
    const onQueuedOffline = vi.fn();
    const onSaved = vi.fn();
    const onClose = vi.fn();

    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    render(
      <ActivityLoggerModal
        open
        onClose={onClose}
        onSaved={onSaved}
        onQueuedOffline={onQueuedOffline}
        orgId="org-1"
        userId="user-op"
        role="operator"
        operatorId="op-1"
        date="2026-04-10"
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        assignments={ASSIGNMENTS}
        editingActivity={makeSavedRow({ id: 'act-edit-99', status: 'flagged', site_or_well: 'Well 1', updated_at: '2026-04-10T09:15:30.123Z' })}
        sampleOnly={false}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(onQueuedOffline).toHaveBeenCalledTimes(1);
    });
    expect(onQueuedOffline).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'submitted' }),
      { editingId: 'act-edit-99', expectedUpdatedAt: '2026-04-10T09:15:30.123Z' },
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('auto-calculates readonly Duration and requires Start Pressure In/Out and Product Turbidity (NTU) for backwash', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ id: 'act-bw-1', activity_type: 'backwash' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[{ id: 'loc-pavia', name: 'Pavia Plant', sort_order: 0 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    await user.selectOptions(screen.getByLabelText(/Activity Type/i), 'backwash');
    await selectLocation(user, 'Pavia Plant');

    const durationInput = screen.getByLabelText(/Duration \(mins, auto from time\)/i) as HTMLInputElement;
    expect(durationInput.readOnly).toBe(true);

    const startInput = screen.getByLabelText(/Start Time \*/i) as HTMLInputElement;
    const endInput = screen.getByLabelText(/Completion Time \*/i) as HTMLInputElement;
    fireEvent.change(startInput, { target: { value: '00:22' } });
    fireEvent.change(endInput, { target: { value: '00:50' } });
    await waitFor(() => expect(durationInput.value).toBe('28'));

    // Bypass native HTML `required` tooltip via form submit to verify app-level validation guard.
    // A Pavia backwash must say which MMF(s) were backwashed before anything else is checked.
    fireEvent.submit(durationInput.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Select which MMF\(s\) were backwashed/i);
    await user.click(screen.getByRole('button', { name: 'MMF 3' }));
    await user.click(screen.getByRole('button', { name: 'MMF 2' }));

    fireEvent.submit(durationInput.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Pressure In before backwash starts/i);

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.type(screen.getByLabelText(/Pressure In — Before Backwash \(PSI\)/i), '35');
    await user.type(screen.getByLabelText(/Pressure Out — Before Backwash \(PSI\)/i), '22');
    await user.type(screen.getByLabelText(/Product Turbidity — Start \(NTU\)/i), '1.85');
    await user.type(screen.getByLabelText(/Product Turbidity — End \(NTU\)/i), '0.42');

    // Requires meter Before/After readings when Water Meter Available is selected
    fireEvent.submit(durationInput.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Meter Reading Before Backwash/i);

    await user.type(screen.getByLabelText(/Meter Reading — Before Backwash \(m³\)/i), '1050.2');
    await user.type(screen.getByLabelText(/Meter Reading — After Backwash \(m³\)/i), '1068.7');
    expect(screen.getByText(/Volume Used: 1068\.7 − 1050\.2 = 18\.50 m³/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'backwash',
      details: {
        filterUnit: 'MMF 2, MMF 3',
        filterUnits: ['MMF 2', 'MMF 3'],
        backwashDurationMin: 28,
        backwashPressureInPsi: 35,
        backwashPressureOutPsi: 22,
        productTurbidityStartNtu: 1.85,
        productTurbidityEndNtu: 0.42,
        waterClarity: 'Clear',
        backwashVolumeMode: 'metered',
        backwashMeterBefore: 1050.2,
        backwashMeterAfter: 1068.7,
        backwashVolumeM3: 18.5,
      },
    });
  });

  it('calculates and saves backwash water volume via Torricelli pipe/pressure calc and bucket fill test when no water meter is available', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock
      .mockResolvedValueOnce({
        data: makeSavedRow({ id: 'act-bw-orifice', activity_type: 'backwash' }),
        error: null,
      })
      .mockResolvedValueOnce({
        data: makeSavedRow({ id: 'act-bw-bucket', activity_type: 'backwash' }),
        error: null,
      });

    const { rerender } = render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[{ id: 'loc-pavia', name: 'Pavia Plant', sort_order: 0 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    await user.selectOptions(screen.getByLabelText(/Activity Type/i), 'backwash');
    await selectLocation(user, 'Pavia Plant');

    fireEvent.change(screen.getByLabelText(/Start Time \*/i), { target: { value: '01:00' } });
    fireEvent.change(screen.getByLabelText(/Completion Time \*/i), { target: { value: '01:30' } });
    await waitFor(() =>
      expect((screen.getByLabelText(/Duration \(mins, auto from time\)/i) as HTMLInputElement).value).toBe('30'),
    );

    await user.click(screen.getByRole('button', { name: 'MMF 1' }));
    await user.type(screen.getByLabelText(/Pressure In — Before Backwash \(PSI\)/i), '30');
    await user.type(screen.getByLabelText(/Pressure Out — Before Backwash \(PSI\)/i), '19');
    await user.type(screen.getByLabelText(/Product Turbidity — Start \(NTU\)/i), '1.1');
    await user.type(screen.getByLabelText(/Product Turbidity — End \(NTU\)/i), '0.35');

    await user.click(screen.getByRole('button', { name: 'No Meter — Pipe & Pressure (Flushing Calc)' }));
    const diaInput = screen.getByLabelText(/Backwash Pipe \/ Drain Diameter \(mm\)/i);
    fireEvent.submit(diaInput.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Pipe \/ Drain Diameter/i);

    await user.click(screen.getByRole('button', { name: '2" (50mm)' }));
    await user.type(screen.getByLabelText(/Pressure During Backwash \(PSI\)/i), '15');
    expect(screen.getByText(/Est\. Volume Used \(Q = μ·A·√\(2ΔP\/ρ\) × t\):/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'backwash',
      details: {
        backwashDurationMin: 30,
        backwashVolumeMode: 'orifice',
        backwashPipeDiameterMm: 50,
        backwashOrificePressurePsi: 15,
        backwashDischargeCoeff: 0.6,
      },
    });
    expect(Number(activityInsertPayloads[0]?.details && (activityInsertPayloads[0].details as Record<string, unknown>).backwashVolumeM3)).toBeGreaterThan(25);

    rerender(
      <ActivityLoggerModal
        {...loggerProps}
        open={false}
        pmLocations={[{ id: 'loc-pavia', name: 'Pavia Plant', sort_order: 0 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    rerender(
      <ActivityLoggerModal
        {...loggerProps}
        open
        pmLocations={[{ id: 'loc-pavia', name: 'Pavia Plant', sort_order: 0 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    await user.selectOptions(screen.getByLabelText(/Activity Type/i), 'backwash');
    await selectLocation(user, 'Pavia Plant');

    fireEvent.change(screen.getByLabelText(/Start Time \*/i), { target: { value: '02:00' } });
    fireEvent.change(screen.getByLabelText(/Completion Time \*/i), { target: { value: '02:30' } });
    await waitFor(() =>
      expect((screen.getByLabelText(/Duration \(mins, auto from time\)/i) as HTMLInputElement).value).toBe('30'),
    );

    await user.click(screen.getByRole('button', { name: 'MMF 4' }));
    await user.type(screen.getByLabelText(/Pressure In — Before Backwash \(PSI\)/i), '28');
    await user.type(screen.getByLabelText(/Pressure Out — Before Backwash \(PSI\)/i), '18');
    await user.type(screen.getByLabelText(/Product Turbidity — Start \(NTU\)/i), '0.9');
    await user.type(screen.getByLabelText(/Product Turbidity — End \(NTU\)/i), '0.3');

    await user.click(screen.getByRole('button', { name: 'No Meter — Bucket / Drum Fill Test' }));
    const secInput = screen.getByLabelText(/Time to Fill Container \(seconds\)/i);
    fireEvent.submit(secInput.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Time to Fill Container/i);

    await user.type(secInput, '10');
    expect(screen.getByText(/Est\. Volume Used: \(20 L ÷ 10 s = 2\.00 LPS\) × 30 mins = 3\.60 m³/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
    expect(activityInsertPayloads[1]).toMatchObject({
      activity_type: 'backwash',
      details: {
        backwashDurationMin: 30,
        backwashVolumeMode: 'bucket_test',
        backwashContainerLiters: 20,
        backwashFillSeconds: 10,
        backwashEstimatedFlowLps: 2,
        backwashVolumeM3: 3.6,
      },
    });
  });

  it('asks only for account & current meter reading on reconnection and disconnection without brand/serial fields', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock
      .mockResolvedValueOnce({
        data: makeSavedRow({ id: 'act-reconn-1', activity_type: 'reconnection' }),
        error: null,
      })
      .mockResolvedValueOnce({
        data: makeSavedRow({ id: 'act-disconn-1', activity_type: 'disconnection' }),
        error: null,
      });

    const { rerender } = render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[{ id: 'loc-bar2', name: 'BAR Phase 2', sort_order: 0 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    await user.selectOptions(screen.getByLabelText(/Activity Type/i), 'reconnection');
    await selectLocation(user, 'BAR Phase 2');

    expect(screen.queryByLabelText(/Old Brand \/ Serial/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/New Brand \/ Serial/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Meter Running\?/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Needs Declogging\?/i)).not.toBeInTheDocument();

    const reconnReading = screen.getByLabelText(/Current Meter Reading Upon Reconnection \(m³\)/i);
    fireEvent.submit(reconnReading.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/upon reconnection/i);

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.type(reconnReading, '124.5');
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'reconnection',
      details: {
        reconnectionReading: 124.5,
      },
    });
    expect(activityInsertPayloads[0]?.details).not.toHaveProperty('oldMeterSerial');
    expect(activityInsertPayloads[0]?.details).not.toHaveProperty('newMeterSerial');

    rerender(
      <ActivityLoggerModal
        {...loggerProps}
        open={false}
        pmLocations={[{ id: 'loc-bar2', name: 'BAR Phase 2', sort_order: 0 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    rerender(
      <ActivityLoggerModal
        {...loggerProps}
        open
        pmLocations={[{ id: 'loc-bar2', name: 'BAR Phase 2', sort_order: 0 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    await user.selectOptions(screen.getByLabelText(/Activity Type/i), 'disconnection');
    await selectLocation(user, 'BAR Phase 2');

    expect(screen.queryByLabelText(/Old Brand \/ Serial/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/New Brand \/ Serial/i)).not.toBeInTheDocument();

    const disconnReading = screen.getByLabelText(/Meter Reading Upon Disconnection \(m³\)/i);
    fireEvent.submit(disconnReading.closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent(/upon disconnection/i);

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.type(disconnReading, '88.25');
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
    expect(activityInsertPayloads[1]).toMatchObject({
      activity_type: 'disconnection',
      details: {
        disconnectionReading: 88.25,
      },
    });
  });

  const SAVED_PM_LOCATIONS = [
    { id: 'loc-1', name: 'Pavia Plant', sort_order: 0 },
    { id: 'loc-2', name: 'Wakeboard Plant', sort_order: 1 },
    { id: 'loc-3', name: 'BAR Phase 2', sort_order: 2 },
  ];

  it('keeps the chosen PM date and requires confirmation for earlier work', async () => {
    const user = userEvent.setup();
    const modal = (open: boolean) => <ActivityLoggerModal {...loggerProps} open={open}
      pmLocations={SAVED_PM_LOCATIONS} onClose={vi.fn()} onSaved={vi.fn()}
      linkedPmTask={{ ...LINKED_PM, locations: ['BAR Phase 2'], scheduled_date: '2026-04-17' }} />;
    const { rerender } = render(modal(true));
    const submit = screen.getByRole('button', { name: /Log Activity & Complete PM/i });
    expect(submit).toBeDisabled();
    const confirm = await screen.findByRole('checkbox', { name: /Confirm this work/i });
    await user.click(confirm);
    expect(submit).toBeEnabled();
    rerender(modal(false));
    rerender(modal(true));
    expect(screen.getByRole('button', { name: /Log Activity & Complete PM/i })).toBeDisabled();
  });

  it('requires selecting Well / Pump / Site * from Saved PM Locations', async () => {
    const user = userEvent.setup();
    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={SAVED_PM_LOCATIONS}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Well \/ Pump \/ Site is required/i);
    expect(activityInsertSingleMock).not.toHaveBeenCalled();
  });

  it('filters Saved PM Locations by initial letter and submits the selected saved location', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ site_or_well: 'Wakeboard Plant' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={SAVED_PM_LOCATIONS}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    const input = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.type(input, 'wa');

    expect(await screen.findByRole('option', { name: /Wakeboard Plant/i })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Pavia Plant/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('option', { name: /Wakeboard Plant/i }));
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      site_or_well: 'Wakeboard Plant',
    });
  });

  it('blocks operators from adding new Saved PM Locations or submitting unlisted custom text', async () => {
    const user = userEvent.setup();
    render(
      <ActivityLoggerModal
        {...loggerProps}
        role="operator"
        canManagePmLocations={false}
        pmLocations={SAVED_PM_LOCATIONS}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const input = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.type(input, 'New Booster 9');

    expect(screen.queryByRole('button', { name: /\+ Add "New Booster 9"/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/not in Saved PM Locations/i);
    expect(pmLocationInsertSingleMock).not.toHaveBeenCalled();
    expect(activityInsertSingleMock).not.toHaveBeenCalled();
  });

  it('lets authorized managers/admins add a new location into Saved PM Locations inline and submit', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const onPmLocationAdded = vi.fn();
    pmLocationInsertSingleMock.mockResolvedValue({
      data: { id: 'loc-new', name: 'New Booster 9', sort_order: 3 },
      error: null,
    });
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ site_or_well: 'New Booster 9' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        role="admin"
        canManagePmLocations
        pmLocations={SAVED_PM_LOCATIONS}
        onPmLocationAdded={onPmLocationAdded}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    const input = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.type(input, 'New Booster 9');

    const addBtn = await screen.findByRole('button', { name: /\+ Add "New Booster 9" to Saved PM Locations/i });
    fireEvent.mouseDown(addBtn);

    await waitFor(() => expect(pmLocationInsertSingleMock).toHaveBeenCalledTimes(1));
    expect(pmLocationInsertPayloads[0]).toEqual({
      organization_id: 'org-1',
      name: 'New Booster 9',
      sort_order: 3,
      area_code: null,
      site_type: 'well',
      tank_type: 'none',
      network_group: null,
      is_active: true,
    });
    expect(onPmLocationAdded).toHaveBeenCalledWith({ id: 'loc-new', name: 'New Booster 9', sort_order: 3 });
    expect((input as HTMLInputElement).value).toBe('New Booster 9');

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      site_or_well: 'New Booster 9',
    });
  });

  it('preserves a legacy site_or_well on edit, while requiring a Saved PM Location if cleared', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const onQueuedOffline = vi.fn();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });

    const { rerender } = render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={SAVED_PM_LOCATIONS}
        editingActivity={makeSavedRow({ id: 'act-leg-1', site_or_well: 'Old Unlisted Site' })}
        onQueuedOffline={onQueuedOffline}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(onQueuedOffline).toHaveBeenCalledTimes(1));
    expect(onQueuedOffline.mock.calls[0][0]).toMatchObject({
      site_or_well: 'Old Unlisted Site',
    });

    rerender(
      <ActivityLoggerModal
        {...loggerProps}
        open={false}
        pmLocations={SAVED_PM_LOCATIONS}
        editingActivity={makeSavedRow({ id: 'act-leg-1', site_or_well: 'Old Unlisted Site' })}
        onQueuedOffline={onQueuedOffline}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );
    rerender(
      <ActivityLoggerModal
        {...loggerProps}
        open
        pmLocations={SAVED_PM_LOCATIONS}
        editingActivity={makeSavedRow({ id: 'act-leg-1', site_or_well: 'Old Unlisted Site' })}
        onQueuedOffline={onQueuedOffline}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.clear(screen.getByLabelText(/Well \/ Pump \/ Site \*/i));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Well \/ Pump \/ Site is required/i);
  });

  it('offers active pressure points only and warns on zero PSI without rejecting the measurement', async () => {
    render(<ActivityLoggerModal {...loggerProps} initialActivityType="pressure_monitoring"
      onClose={vi.fn()} onSaved={vi.fn()} pmLocations={[
        { id:'pt', name:'Far end', sort_order:0, area_code:'BAR', pressure_min_psi:7 },
        { id:'inactive', name:'Inactive', sort_order:1, pressure_min_psi:5, is_active:false },
        { id:'ordinary', name:'Ordinary site', sort_order:2 },
      ]} />);
    const points = screen.getByLabelText('Pressure monitoring point');
    expect(within(points).getAllByRole('option')).toHaveLength(2);
    fireEvent.change(points, { target: { value:'Far end' } });
    const input = screen.getByLabelText('Line pressure (PSI)');
    fireEvent.change(input, { target: { value:'0' } });
    expect(input).toBeValid();
    expect(screen.getByText(/Below minimum.*7 PSI/)).toBeVisible();
    fireEvent.change(input, { target: { value:'7' } });
    expect(screen.getByText(/Meets minimum.*7 PSI/)).toBeVisible();
  });

  it('matches 3-char service area prefix from 12-digit customer account, offers sub-unit chips without guessing chars 4-6, and leaves field empty if unmatched', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ActivityLoggerModal
        {...loggerProps}
        initialActivityType="meter_inst"
        pmLocations={SAVED_PM_LOCATIONS}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    const accInput = screen.getByLabelText(/Account #/i);
    await user.type(accInput, 'BARSO2003004');
    await waitFor(() => {
      expect((screen.getByLabelText(/Block & Lot/i) as HTMLInputElement).value).toBe('Block 003 Lot 004');
    });
    expect((screen.getByLabelText(/Well \/ Pump \/ Site \*/i) as HTMLInputElement).value).toBe('');

    const barPhase2Chip = screen.getByRole('button', { name: 'BAR Phase 2' });
    expect(screen.getByRole('button', { name: 'BAR Phase 1' })).toBeInTheDocument();
    await user.click(barPhase2Chip);
    expect((screen.getByLabelText(/Well \/ Pump \/ Site \*/i) as HTMLInputElement).value).toBe('BAR Phase 2');

    rerender(
      <ActivityLoggerModal
        {...loggerProps}
        open={false}
        initialActivityType="meter_inst"
        pmLocations={SAVED_PM_LOCATIONS}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );
    rerender(
      <ActivityLoggerModal
        {...loggerProps}
        open
        initialActivityType="meter_inst"
        pmLocations={SAVED_PM_LOCATIONS}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/Account #/i), 'XYZ099003004');
    await waitFor(() => {
      expect((screen.getByLabelText(/Block & Lot/i) as HTMLInputElement).value).toBe('Block 003 Lot 004');
    });
    expect((screen.getByLabelText(/Well \/ Pump \/ Site \*/i) as HTMLInputElement).value).toBe('');
  });

  it('auto-locks Pavia Plant and validates/submits PAC & Polymer dosing quantities in sacks and kg', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ activity_type: 'chemical_dosing', site_or_well: 'Pavia Plant' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[...SAVED_PM_LOCATIONS, { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 2 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'chemical_dosing');

    const siteInput = screen.getByLabelText(/Site \/ Well \/ Location \*/i) as HTMLInputElement;
    expect(siteInput).toHaveAttribute('readonly');
    expect(siteInput.value).toBe('Pavia Plant');

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/positive quantity/i);

    await user.type(screen.getByLabelText('PAC amount'), '2');
    expect(screen.getByText('Total deducted: 50 kg (2 sacks)')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Polymer (Cationic) unit'), 'kg');
    await user.type(screen.getByLabelText('Polymer (Cationic) amount'), '10');
    expect(screen.getByText('Total deducted: 10 kg (0.4 sacks)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'chemical_dosing',
      site_or_well: 'Pavia Plant',
      details: expect.objectContaining({
        pacAmount: 2,
        pacUnit: 'sacks',
        pacKg: 50,
        pacSacks: 2,
        polymerAmount: 10,
        polymerUnit: 'kg',
        polymerKg: 10,
        polymerSacks: 0.4,
      }),
    });
  });

  it('restores a legacy draft missing chemicalDosing without crashing when switching to chemical_dosing', async () => {
    const user = userEvent.setup();
    const legacyDraft = {
      draftKey: 'new',
      ownerUserId: 'user-1',
      savedAt: '2026-12-02T10:00:00.000Z',
      newLogId: 'draft-log-1',
      activityType: 'pump_monitoring',
      leadOpId: 'op-1',
      crewOpIds: [],
      shiftTypeId: 'shift-day',
      areaCodeId: 'area-pl',
      siteOrWell: 'Well 1',
      blockLot: '',
      startedHHMM: '08:00',
      completedHHMM: '08:30',
      notes: 'Legacy draft note',
      gpsLat: 14.5995,
      gpsLng: 120.9842,
      gpsAccuracyM: 5,
      gpsSource: 'gps',
      photos: [],
      details: {
        ...INITIAL_ACTIVITY_DETAIL_FIELDS,
        chemicalDosing: undefined,
      } as unknown as ActivityDetailFieldsState,
      joTatJustification: '',
      isSample: false,
    } satisfies offlineQueue.ActivityFormDraft;

    const loadSpy = vi.spyOn(offlineQueue, 'loadActivityDraft').mockResolvedValueOnce(legacyDraft);
    try {
      render(
        <ActivityLoggerModal
          {...loggerProps}
          pmLocations={[...SAVED_PM_LOCATIONS, { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 2 }]}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />,
      );

      await waitFor(() => expect(loadSpy).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByDisplayValue('Legacy draft note')).toBeInTheDocument());

      await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'chemical_dosing');
      expect(screen.getByText('PAC & Polymer Dosing — Pavia Plant')).toBeInTheDocument();
      await user.type(screen.getByLabelText('PAC amount'), '1');
      expect(screen.getByText('Total deducted: 25 kg (1 sack)')).toBeInTheDocument();
    } finally {
      loadSpy.mockRestore();
    }

    // Direct component guard: undefined chemicalDosing prop never crashes ChemicalDosingFields.
    const setFields = vi.fn();
    render(
      <ChemicalDosingFields
        fields={{ ...INITIAL_ACTIVITY_DETAIL_FIELDS, chemicalDosing: undefined as unknown as ActivityDetailFieldsState['chemicalDosing'] }}
        setFields={setFields}
      />,
    );
    expect(screen.getAllByLabelText('PAC amount').length).toBeGreaterThan(0);
  });

  it('offers grams for Polymer (Cationic) only, and previews the kg that will be deducted', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [fields, setFields] = useState<ActivityDetailFieldsState>({ ...INITIAL_ACTIVITY_DETAIL_FIELDS });
      return <ChemicalDosingFields fields={fields} setFields={setFields} />;
    }
    render(<Harness />);

    const polymerUnit = screen.getByLabelText('Polymer (Cationic) unit') as HTMLSelectElement;
    const pacUnit = screen.getByLabelText('PAC unit') as HTMLSelectElement;
    expect(Array.from(polymerUnit.options).map((o) => o.value)).toEqual(['sacks', 'kg', 'g']);
    expect(Array.from(pacUnit.options).map((o) => o.value)).toEqual(['sacks', 'kg']);

    await user.selectOptions(polymerUnit, 'g');
    await user.type(screen.getByLabelText('Polymer (Cationic) amount'), '500');
    expect(screen.getByText('Total deducted: 0.5 kg (0.02 sacks)')).toBeInTheDocument();
  });

  it('defaults Bag Filter micron to 5 um at Pavia Plant, selects BF housings, and logs New vs Washed counts', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ activity_type: 'bag_filter_replacement', site_or_well: 'Pavia Plant' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[...SAVED_PM_LOCATIONS, { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 2 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'bag_filter_replacement');
    const siteInput = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.type(siteInput, 'Pavia');
    const listbox = await screen.findByRole('listbox');
    fireEvent.mouseDown(within(listbox).getByRole('option', { name: /Pavia Plant/i }));

    expect((screen.getByLabelText('Bag filter micron rating') as HTMLSelectElement).value).toBe('5');

    await user.type(screen.getByLabelText('New bag filters qty'), '2');
    await user.type(screen.getByLabelText('Washed bag filters qty'), '3');
    await user.click(screen.getByRole('button', { name: 'BF1' }));
    await user.click(screen.getByRole('button', { name: 'BF2' }));
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'bag_filter_replacement',
      site_or_well: 'Pavia Plant',
      details: expect.objectContaining({
        micronRating: '5',
        consumableCode: 'BAG_FILTER_5UM',
        washedConsumableCode: 'BAG_FILTER_5UM_WASHED',
        newCount: 2,
        washedCount: 3,
        washedReturnedCount: 0,
        housings: ['BF1', 'BF2'],
      }),
    });
  });

  it('allows logging a washing-only Bag Filter restock at Pavia Plant with no housings selected', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ activity_type: 'bag_filter_replacement', site_or_well: 'Pavia Plant' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[...SAVED_PM_LOCATIONS, { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 2 }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'bag_filter_replacement');
    const siteInput = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.type(siteInput, 'Pavia');
    const listbox = await screen.findByRole('listbox');
    fireEvent.mouseDown(within(listbox).getByRole('option', { name: /Pavia Plant/i }));

    await user.type(screen.getByLabelText('Dirty bag filters washed and restocked qty'), '6');
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'bag_filter_replacement',
      site_or_well: 'Pavia Plant',
      details: expect.objectContaining({
        micronRating: '5',
        consumableCode: 'BAG_FILTER_5UM',
        washedConsumableCode: 'BAG_FILTER_5UM_WASHED',
        newCount: 0,
        washedCount: 0,
        washedReturnedCount: 6,
      }),
    });
  });

  it('logs a multi-item stock_transfer from Pavia Plant to Wakeboard Plant with 45 kg drum conversion', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ activity_type: 'stock_transfer', site_or_well: 'Pavia Plant' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[
          ...SAVED_PM_LOCATIONS,
          { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 2 },
          { id: 'loc-wake', name: 'Wakeboard Plant', sort_order: 3 },
        ]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'stock_transfer');
    const siteInput = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.type(siteInput, 'Pavia');
    const listbox = await screen.findByRole('listbox');
    fireEvent.mouseDown(within(listbox).getByRole('option', { name: /Pavia Plant/i }));

    const destSelect = screen.getByLabelText('Destination Site (To)') as HTMLSelectElement;
    expect(destSelect.tagName).toBe('SELECT');
    await user.click(screen.getByRole('button', { name: /→ Wakeboard Plant/i }));
    expect(destSelect.value).toBe('Wakeboard Plant');
    await user.selectOptions(screen.getByLabelText('Transfer Item 1'), 'CHLORINE_GRAN');
    await user.selectOptions(screen.getByLabelText('Transfer Unit 1'), 'drum_45kg');
    await user.type(screen.getByLabelText('Transfer Quantity 1'), '2');
    expect(screen.getByText('Total: 90 kg')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Vehicle / Plate #'), 'ABC-1234');
    await user.type(screen.getByLabelText('DR / Transfer Slip #'), 'XFER-88');

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'stock_transfer',
      site_or_well: 'Pavia Plant',
      details: expect.objectContaining({
        destinationSite: 'Wakeboard Plant',
        vehicleOrPlate: 'ABC-1234',
        referenceNo: 'XFER-88',
        items: [
          expect.objectContaining({
            itemCode: 'CHLORINE_GRAN',
            quantity: 2,
            packUnit: 'drum_45kg',
            baseQty: 90,
            baseUnit: 'kg',
          }),
        ],
      }),
    });
  });

  it('shows Zeomedia Filter 1-4 chips for Wakeboard Plant backwash and saves selected filterUnit', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ activity_type: 'backwash', site_or_well: 'Wakeboard Plant' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[
          { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 1 },
          { id: 'loc-wb', name: 'Wakeboard Plant', sort_order: 2 },
        ]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'backwash');
    const siteInput = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.type(siteInput, 'Wakeboard');
    const listbox = await screen.findByRole('listbox');
    fireEvent.mouseDown(within(listbox).getByRole('option', { name: /Wakeboard Plant/i }));

    expect(screen.getByRole('button', { name: 'Zeomedia Filter 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zeomedia Filter 2' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zeomedia Filter 3' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zeomedia Filter 4' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Zeomedia Filter 3' }));

    await user.type(screen.getByLabelText(/Start Time \*/i), '08:00');
    await user.type(screen.getByLabelText(/Pressure In — Before Backwash \(PSI\) \*/i), '35');
    await user.type(screen.getByLabelText(/Pressure Out — Before Backwash \(PSI\) \*/i), '22');
    await user.type(screen.getByLabelText(/Product Turbidity — Start \(NTU\) \*/i), '1.2');
    await user.type(screen.getByLabelText(/Product Turbidity — End \(NTU\) \*/i), '0.4');
    await user.type(screen.getByLabelText(/Meter Reading — Before Backwash \(m³\) \*/i), '1000');
    await user.type(screen.getByLabelText(/Meter Reading — After Backwash \(m³\) \*/i), '1012');

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'backwash',
      site_or_well: 'Wakeboard Plant',
      details: expect.objectContaining({
        filterUnit: 'Zeomedia Filter 3',
      }),
    });
  });

  it('auto-captures location_id, event-time genset_id, and genset_assigned_at on genset_monitoring logs', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ activity_type: 'genset_monitoring', site_or_well: 'BAR Well 1' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[
          { id: 'loc-bar1', name: 'BAR Well 1', sort_order: 10, area_code: 'BAR', site_type: 'well', tank_type: 'ewt', is_active: true },
        ]}
        gensets={[
          {
            id: 'gs-bar1',
            control_no: 'GS-01',
            brand_model: 'Cummins',
            kva_rating: '100 kVA',
            fuel_type: 'Diesel',
            status: 'active',
            current_location: 'BAR Well 1',
            location_id: 'loc-bar1',
            assigned_at: '2026-12-01T00:00:00Z',
            notes: null,
          },
        ]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'genset_monitoring');
    const siteInput = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
    await user.type(siteInput, 'BAR');
    const listbox = await screen.findByRole('listbox');
    fireEvent.mouseDown(within(listbox).getByRole('option', { name: /BAR Well 1/i }));

    const unitSelect = screen.getByLabelText('Genset Unit') as HTMLSelectElement;
    expect(unitSelect.value).toBe('gs-bar1');

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'genset_monitoring',
      site_or_well: 'BAR Well 1',
      location_id: 'loc-bar1',
      genset_id: 'gs-bar1',
      genset_assigned_at: '2026-12-01T00:00:00Z',
    });
  });

  it('shows site-appropriate VFD controller set frequency inputs for pump_monitoring and hides them on non-VFD sites', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[
          { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 1, site_type: 'plant', is_active: true },
          { id: 'loc-wb', name: 'Wakeboard Plant', sort_order: 2, site_type: 'plant', is_active: true },
          { id: 'loc-bar1', name: 'BAR Well 1', sort_order: 10, area_code: 'BAR', site_type: 'well', is_active: true },
          { id: 'loc-bar2', name: 'BAR Well 2', sort_order: 13, area_code: 'BAR', site_type: 'well', is_active: true },
          { id: 'loc-dhp', name: 'DHP Entrance', sort_order: 60, area_code: 'DHP', site_type: 'pumphouse', is_active: true },
        ]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    const pickSite = async (query: string, optionName: string) => {
      const siteInput = screen.getByLabelText(/Well \/ Pump \/ Site \*/i);
      await user.clear(siteInput);
      await user.type(siteInput, query);
      const listbox = await screen.findByRole('listbox');
      fireEvent.mouseDown(within(listbox).getByRole('option', { name: new RegExp(optionName, 'i') }));
    };

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'pump_monitoring');

    // Non-VFD well hides VFD inputs
    await pickSite('BAR Well 2', 'BAR Well 2');
    expect(screen.queryByLabelText('Controller Set Freq. (Hz)')).not.toBeInTheDocument();

    // Non-VFD DHP Entrance hides VFD inputs
    await pickSite('DHP', 'DHP Entrance');
    expect(screen.queryByLabelText('Controller Set Freq. (Hz)')).not.toBeInTheDocument();

    // VFD well shows single Controller Set Freq. (Hz)
    await pickSite('BAR Well 1', 'BAR Well 1');
    expect(screen.getByLabelText('Controller Set Freq. (Hz)')).toBeInTheDocument();

    // Wakeboard Plant shows Distribution Pump Set Freq. (Hz)
    await pickSite('Wakeboard', 'Wakeboard Plant');
    expect(screen.getByLabelText('Distribution Pump Set Freq. (Hz)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Raw Pump Set Freq. (Hz)')).not.toBeInTheDocument();

    // Pavia Plant shows all 3 VFD inputs and saves them
    await pickSite('Pavia', 'Pavia Plant');
    await user.type(screen.getByLabelText('Raw Pump Set Freq. (Hz)'), '45.5');
    await user.type(screen.getByLabelText('Booster Clarifier→MMF Set Freq. (Hz)'), '50');
    await user.type(screen.getByLabelText('Distribution Pump Set Freq. (Hz)'), '48.2');

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'pump_monitoring',
      site_or_well: 'Pavia Plant',
      details: expect.objectContaining({
        vfdRawPumpFreqHz: 45.5,
        vfdBoosterClarifierMmfFreqHz: 50,
        vfdDistributionPumpFreqHz: 48.2,
      }),
    });
  });

  it('pre-fills desludging units from a PMS Floc Tank 1, 2 and 3 task and submits multi-unit desludging details', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[
          { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 1, site_type: 'plant', is_active: true },
          { id: 'loc-floc1', name: 'Pavia Plant Floc Tank 1', sort_order: 101, site_type: 'sedimentation', tank_type: 'sedimentation', is_active: true },
        ]}
        linkedPmTask={{
          id: 'pm-desludge-1',
          activity_type: 'TANK',
          title: 'Desludging of Floc Tank 1, 2 and 3',
          locations: ['Pavia Plant'],
          asset: null,
          assigned_operator_ids: ['op-1'],
        }}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    const activitySelect = screen.getByLabelText(/Activity Type \*/i) as HTMLSelectElement;
    expect(activitySelect.value).toBe('desludging');
    expect(screen.getByText('3 units')).toBeInTheDocument();

    // Add Clarifier 1, fill runs & clarity, submit
    await user.click(screen.getByRole('button', { name: 'Clarifier 1' }));
    expect(screen.getByText('4 units')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Desludge Runs / Cycles'), '2');
    await user.selectOptions(screen.getByLabelText('Desludge Discharge Clarity'), 'Heavy Sludge');

    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: /Log Activity & Complete PM/i }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'desludging',
      site_or_well: 'Pavia Plant',
      pm_task_id: 'pm-desludge-1',
      details: expect.objectContaining({
        units: [
          'Pavia Plant Floc Tank 1',
          'Pavia Plant Floc Tank 2',
          'Pavia Plant Floc Tank 3',
          'Pavia Plant Clarifier 1',
        ],
        runsCount: 2,
        dischargeClarity: 'Heavy Sludge',
      }),
    });
  });

  it('requires at least one Floc Tank or Clarifier unit when logging standalone desludging', async () => {
    const user = userEvent.setup();
    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[
          { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 1, site_type: 'plant', is_active: true },
        ]}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'desludging');
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least one Floc Tank or Clarifier/i);
  });

  it('requires chlorination point for Pavia Plant and Wakeboard chlorine refills and clears it for other sites', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ id: 'act-chl-plant', activity_type: 'chlorine_refill' }),
      error: null,
    });

    const plantLocations = [
      { id: 'loc-pavia', name: 'Pavia Plant', sort_order: 1, site_type: 'plant', is_active: true },
      { id: 'loc-wake', name: 'Wakeboard Plant', sort_order: 2, site_type: 'plant', is_active: true },
      { id: 'loc-w1', name: 'Well 1', sort_order: 3, site_type: 'pumphouse', is_active: true },
    ];

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={plantLocations}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'chlorine_refill');
    await selectLocation(user, 'Pavia Plant');

    expect(screen.getByRole('group', { name: 'Chlorination point' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Raw Water' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Product Water' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Both (Raw & Product)' })).toHaveAttribute('aria-pressed', 'false');

    await user.selectOptions(screen.getByLabelText(/Chlorine type/i), 'Calcium Hypochlorite 70% (granules)');
    await user.type(screen.getByLabelText(/Drum level before/i), '25');
    await user.type(screen.getByLabelText(/Chlorine added/i), '3');
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/chlorination point/i);
    expect(activityInsertSingleMock).not.toHaveBeenCalled();

    // Select Both -> shows two separate drum sections & carries already-typed values into Raw drum
    await user.click(screen.getByRole('button', { name: 'Both (Raw & Product)' }));
    expect(screen.getByRole('button', { name: /Both \(Raw & Product\)/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Both (Raw & Product Water)')).toBeInTheDocument();
    expect(screen.getByLabelText(/Raw drum level before/i)).toHaveValue(25);
    expect(screen.getByLabelText(/Raw chlorine added/i)).toHaveValue(3);
    expect(screen.getByLabelText(/Product drum level before/i)).toHaveValue(null);
    expect(screen.getByLabelText(/Product chlorine added/i)).toHaveValue(null);

    // Switch to Well 1 -> selector & dual-drum inputs hide & stale point clears
    await selectLocation(user, 'Well 1');
    expect(screen.queryByRole('group', { name: 'Chlorination point' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Raw drum level before/i)).not.toBeInTheDocument();

    // Switch to Wakeboard Plant -> selector reappears cleared
    await selectLocation(user, 'Wakeboard Plant');
    expect(screen.getByRole('group', { name: 'Chlorination point' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Both (Raw & Product)' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: 'Product Water' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'chlorine_refill',
      site_or_well: 'Wakeboard Plant',
      details: expect.objectContaining({
        chlorinationPoint: 'product_water',
        drumLevelBefore: 25,
        amountAdded: 3,
        amountUnit: 'kg',
      }),
    });
  });

  it('asks for two drums and two chlorine amounts when Both is selected and submits combined total', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    activityInsertSingleMock.mockResolvedValue({
      data: makeSavedRow({ id: 'act-chl-both', activity_type: 'chlorine_refill' }),
      error: null,
    });

    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[{ id: 'loc-pavia', name: 'Pavia Plant', sort_order: 1, site_type: 'plant', is_active: true }]}
        onClose={vi.fn()}
        onSaved={onSaved}
      />,
    );

    await user.selectOptions(screen.getByLabelText(/Activity Type \*/i), 'chlorine_refill');
    await selectLocation(user, 'Pavia Plant');
    await user.click(screen.getByRole('button', { name: 'Both (Raw & Product)' }));
    await user.selectOptions(screen.getByLabelText(/Chlorine type/i), 'Calcium Hypochlorite 70% (granules)');

    // Fill only Raw Water drum -> blocks submit until Product Water drum is filled
    await user.type(screen.getByLabelText(/Raw drum level before/i), '20');
    await user.type(screen.getByLabelText(/Raw drum level after/i), '60');
    await user.type(screen.getByLabelText(/Raw chlorine added/i), '1.5');
    await user.type(screen.getByLabelText(/Raw water added/i), '40');
    await user.click(screen.getByRole('button', { name: 'Test attach GPS' }));
    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Product Water drum level/i);
    expect(activityInsertSingleMock).not.toHaveBeenCalled();

    // Fill Product Water drum -> shows combined total and saves both drums + total amountAdded
    await user.type(screen.getByLabelText(/Product drum level before/i), '15');
    await user.type(screen.getByLabelText(/Product drum level after/i), '55');
    await user.type(screen.getByLabelText(/Product chlorine added/i), '2.25');
    await user.type(screen.getByLabelText(/Product water added/i), '35');

    expect(screen.getByText(/Total chlorine added \(Raw \+ Product\)/i)).toHaveTextContent('3.75 kg');

    await user.click(screen.getByRole('button', { name: 'Submit Activity Log' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(activityInsertPayloads[0]).toMatchObject({
      activity_type: 'chlorine_refill',
      site_or_well: 'Pavia Plant',
      details: expect.objectContaining({
        chlorinationPoint: 'both',
        rawDrumLevelBefore: 20,
        rawDrumLevelAfter: 60,
        rawAmountAdded: 1.5,
        rawWaterAddedLiters: 40,
        productDrumLevelBefore: 15,
        productDrumLevelAfter: 55,
        productAmountAdded: 2.25,
        productWaterAddedLiters: 35,
        amountAdded: 3.75,
        waterAddedLiters: 75,
        amountUnit: 'kg',
      }),
    });
  });

  it('hydrates saved dual-drum readings when editing a Both chlorine refill log', async () => {
    render(
      <ActivityLoggerModal
        {...loggerProps}
        pmLocations={[{ id: 'loc-pavia', name: 'Pavia Plant', sort_order: 1, site_type: 'plant', is_active: true }]}
        editingActivity={makeSavedRow({
          id: 'act-chl-edit',
          activity_type: 'chlorine_refill',
          site_or_well: 'Pavia Plant',
          details: {
            chlorinationPoint: 'both',
            chemicalType: 'Calcium Hypochlorite 70% (granules)',
            drumLevelUnit: 'L',
            amountUnit: 'kg',
            amountAdded: 3.5,
            rawDrumLevelBefore: 18,
            rawDrumLevelAfter: 58,
            rawAmountAdded: 1.5,
            productDrumLevelBefore: 12,
            productDrumLevelAfter: 52,
            productAmountAdded: 2,
          },
        })}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByRole('group', { name: 'Chlorination point' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Both \(Raw & Product\)/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/Raw drum level before/i)).toHaveValue(18);
    expect(screen.getByLabelText(/Raw chlorine added/i)).toHaveValue(1.5);
    expect(screen.getByLabelText(/Product drum level before/i)).toHaveValue(12);
    expect(screen.getByLabelText(/Product chlorine added/i)).toHaveValue(2);
    expect(screen.getByText(/Total chlorine added \(Raw \+ Product\)/i)).toHaveTextContent('3.5 kg');
  });

  it('displays the Head flag comment inside the edit modal when correcting a flagged log', () => {
    render(
      <ActivityLoggerModal
        {...loggerProps}
        editingReviewerName="Engr. Santos"
        editingActivity={makeSavedRow({
          id: 'act-flagged-note',
          status: 'flagged',
          site_or_well: 'Well 1',
          verified_by: 'head-1',
          review_note: 'Please upload a clearer photo of the flowmeter dial.',
        })}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.getByText(/Flagged by Engr\. Santos:/i)).toBeInTheDocument();
    expect(screen.getByText(/Please upload a clearer photo of the flowmeter dial\./)).toBeInTheDocument();
    expect(screen.getByText(/Update the log below and save changes to resubmit it for verification\./)).toBeInTheDocument();
  });
});
