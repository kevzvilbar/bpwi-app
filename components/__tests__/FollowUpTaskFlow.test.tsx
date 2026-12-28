import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DetailFlagBox from '@/components/activities/DetailFlagBox';
import DetailFollowUpSection from '@/components/activities/DetailFollowUpSection';
import JobOrderAttemptsList from '@/components/activities/JobOrderAttemptsList';
import MonitorAlertBar from '@/components/activities/MonitorAlertBar';
import { ActivityDetailFooter } from '@/components/activities/ActivityDetailPanel';
import ActivityFeedList from '@/components/activities/ActivityFeedList';
import FollowUpTaskModal, { type FollowUpModalSource } from '@/components/activities/FollowUpTaskModal';
import ChlorineRefillFields from '@/components/ChlorineRefillFields';
import ShiftHandoversTab from '@/components/ShiftHandoversTab';
import { INITIAL_ACTIVITY_DETAIL_FIELDS } from '@/lib/activity-logger-details';
import type { DailyActivityRow, JobOrderRow } from '@/lib/activity-types';
import type { JobOrderAttemptSummary } from '@/lib/job-order-attempts';

const createJobOrderRowMock = vi.fn();
const updateJobOrderDetailsRowMock = vi.fn();
const updateJobOrderStatusRowMock = vi.fn();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({}),
}));

vi.mock('@/lib/field-ops-api', () => ({
  createJobOrderRow: (...args: unknown[]) => createJobOrderRowMock(...args),
  updateJobOrderDetailsRow: (...args: unknown[]) => updateJobOrderDetailsRowMock(...args),
  updateJobOrderStatusRow: (...args: unknown[]) => updateJobOrderStatusRowMock(...args),
}));

const baseAct: DailyActivityRow = {
  id: 'act-refill-1',
  organization_id: 'org-1',
  activity_date: '2026-12-14',
  logged_by: 'user-op1',
  lead_operator_id: 'op-1',
  crew_operator_ids: [],
  shift_type_id: 'shift-day',
  area_code_id: 'area-pl',
  site_or_well: 'Pavia Plant',
  block_lot: null,
  activity_type: 'chlorine_refill',
  pm_task_id: null,
  job_order_id: null,
  status: 'submitted',
  started_at: '2026-12-14T00:00:00.000Z',
  completed_at: '2026-12-14T01:00:00.000Z',
  gps_lat: null,
  gps_lng: null,
  notes: 'Refilled drum to 50L',
  details: {},
  photo_urls: [],
  photo_storage_paths: [],
  photos_expires_at: null,
  photos_purged_at: null,
  verified_by: null,
  verified_at: null,
  review_note: null,
  is_sample: false,
  created_at: '2026-12-14T01:00:00.000Z',
  updated_at: '2026-12-14T01:00:00.000Z',
};

const baseJo: JobOrderRow = {
  id: 'jo-fu-1',
  organization_id: 'org-1',
  jo_number: 'JO-202612-001',
  title: 'Follow-up: Dosing pump clogged — needs declogging',
  activity_type: 'equipment_repair',
  priority: 'high',
  area_code_id: 'area-pl',
  site_or_well: 'Pavia Plant',
  block_lot: null,
  account_number: null,
  account_name: null,
  contact_number: null,
  description: 'Dosing pump clogged during refill check',
  assigned_operator_ids: ['op-1'],
  deadline: null,
  estimated_hours: 24,
  status: 'pending',
  source_activity_id: 'act-refill-1',
  tat_justification: null,
  created_by: 'user-head-1',
  completed_at: null,
  is_sample: false,
  created_at: '2026-12-14T02:00:00.000Z',
  updated_at: '2026-12-14T02:00:00.000Z',
};

describe('Follow-up Task Flow', () => {
  it('offers direct deletion of a verified log to an authorized admin', async () => {
    const onDelete = vi.fn();
    render(<ActivityDetailFooter act={{ ...baseAct, status: 'verified' }} isAdmin canDelete
      currentUserId="admin" canVerifyActivity canEdit={false} isFlagging={false}
      onVerify={vi.fn()} onToggleFlag={vi.fn()} onPrint={vi.fn()} onEdit={vi.fn()} onDelete={onDelete} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete log' }));
    expect(onDelete).toHaveBeenCalledOnce();
  });

  beforeEach(() => {
    createJobOrderRowMock.mockReset();
    createJobOrderRowMock.mockResolvedValue({ data: baseJo, error: null });
    updateJobOrderDetailsRowMock.mockReset();
    updateJobOrderDetailsRowMock.mockResolvedValue({
      data: { ...baseJo, title: 'Replace dosing injector & flush line', priority: 'medium' },
      error: null,
    });
    updateJobOrderStatusRowMock.mockReset();
    updateJobOrderStatusRowMock.mockResolvedValue({
      data: { ...baseJo, status: 'cancelled' },
      error: null,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('supports Flag & Create Follow-up inside DetailFlagBox with quick clogging chip', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onFlagAndFollowUp = vi.fn();

    render(
      <DetailFlagBox
        actId={baseAct.id}
        isSample={false}
        flagReason=""
        onFlagReasonChange={onChange}
        onCancelFlag={vi.fn()}
        onConfirmFlag={vi.fn()}
        onConfirmFlagAndFollowUp={onFlagAndFollowUp}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Dosing pump clogged — needs declogging' }));
    expect(onChange).toHaveBeenCalledWith('Dosing pump clogged — needs declogging');

    await user.click(screen.getByRole('button', { name: /Flag & Create Follow-up/i }));
    expect(onFlagAndFollowUp).toHaveBeenCalledTimes(1);
  });

  it('shows standalone + Follow-up button for heads/admins even when activity is already verified', async () => {
    const user = userEvent.setup();
    const onCreateFollowUp = vi.fn();

    const { rerender } = render(
      <ActivityDetailFooter
        act={{ ...baseAct, status: 'verified' }}
        canVerifyActivity
        currentUserId="user-head-1"
        canEdit={false}
        canDelete={false}
        isFlagging={false}
        onVerify={vi.fn()}
        onToggleFlag={vi.fn()}
        onPrint={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        canCreateFollowUp
        onCreateFollowUp={onCreateFollowUp}
      />,
    );

    const btn = screen.getByRole('button', { name: '+ Follow-up' });
    await user.click(btn);
    expect(onCreateFollowUp).toHaveBeenCalledTimes(1);

    rerender(
      <ActivityDetailFooter
        act={{ ...baseAct, status: 'verified', is_sample: true }}
        canVerifyActivity
        currentUserId="user-head-1"
        canEdit={false}
        canDelete={false}
        isFlagging={false}
        onVerify={vi.fn()}
        onToggleFlag={vi.fn()}
        onPrint={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        canCreateFollowUp
        onCreateFollowUp={onCreateFollowUp}
      />,
    );
    expect(screen.queryByRole('button', { name: '+ Follow-up' })).toBeNull();
  });

  it('renders linked follow-up tasks in DetailFollowUpSection and dispatches Log Fix', async () => {
    const user = userEvent.setup();
    const onFulfill = vi.fn();
    const opBy = new Map([['op-1', { full_name: 'Jose Marie Alipala Jr' }]]);

    render(
      <DetailFollowUpSection
        followUps={[baseJo]}
        opBy={opBy}
        canLogActivity
        onFulfillJobOrder={onFulfill}
      />,
    );

    expect(screen.getByText('JO-202612-001')).toBeTruthy();
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.getByText(/Jose Marie Alipala Jr/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Log Fix' }));
    expect(onFulfill).toHaveBeenCalledWith(baseJo);
  });

  it('prefills equipment_repair and creates a Pending follow-up job order linked to source_activity_id', async () => {
    const user = userEvent.setup();
    const onCreated = vi.fn();
    const onClose = vi.fn();
    const source: FollowUpModalSource = {
      act: baseAct,
      initialReason: 'Dosing pump clogged',
      fromFlag: true,
    };

    render(
      <FollowUpTaskModal
        open
        source={source}
        orgId="org-1"
        userId="user-head-1"
        operators={[{ id: 'op-1', full_name: 'Jose Marie Alipala Jr' }]}
        areas={[{ id: 'area-pl', code: 'PL', name: 'Plant Operations' }]}
        onClose={onClose}
        onCreated={onCreated}
      />,
    );

    const typeSelect = screen.getByLabelText('Repair / Activity Type') as HTMLSelectElement;
    expect(typeSelect.value).toBe('equipment_repair');
    const titleRow = screen.getByLabelText('Task Title *').closest('.field-row-pair');
    expect(titleRow).toHaveClass('field-row');
    expect(titleRow).toContainElement(typeSelect);
    expect((screen.getByLabelText('Site / Well / Plant') as HTMLInputElement).value).toBe('Pavia Plant');

    await user.click(screen.getByRole('button', { name: 'Create Pending Task' }));

    await waitFor(() => expect(createJobOrderRowMock).toHaveBeenCalledTimes(1));
    const [, insertBody] = createJobOrderRowMock.mock.calls[0];
    expect(insertBody).toMatchObject({
      organization_id: 'org-1',
      jo_number: 'AUTO',
      activity_type: 'equipment_repair',
      priority: 'high',
      status: 'pending',
      source_activity_id: 'act-refill-1',
      assigned_operator_ids: ['op-1'],
      created_by: 'user-head-1',
    });
    expect(onCreated).toHaveBeenCalledWith(baseJo);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('displays Follow-up Pending badge in ActivityFeedList when open follow-ups exist', () => {
    const stationArea = { id: 'area-pl', code: 'PL', name: 'Plant Ops', category: 'station', background_color: '#eef', text_color: '#111' };
    const op = { id: 'op-1', full_name: 'Jose Marie Alipala Jr', default_station: 'PL', position: 'Operator', phone_number: null };
    const areaBy = new Map([['area-pl', stationArea]]);
    const opBy = new Map([['op-1', op]]);
    render(
      <ActivityFeedList
        date="2026-12-14"
        role="manager"
        userId="user-head-1"
        isAdmin={false}
        canLogActivity={false}
        canVerifyActivity
        stationAreas={[stationArea]}
        operators={[op]}
        areaBy={areaBy}
        opBy={opBy}
        filterStatus="all"
        onChangeFilterStatus={vi.fn()}
        filterAreaId=""
        onChangeFilterArea={vi.fn()}
        filterType=""
        onChangeFilterType={vi.fn()}
        filterOpId=""
        onChangeFilterOp={vi.fn()}
        flaggedCount={0}
        revisedCount={0}
        hasActiveFilters={false}
        onResetFilters={vi.fn()}
        activityView="list"
        onChangeActivityView={vi.fn()}
        filteredActivities={[baseAct]}
        verifiableFiltered={[baseAct]}
        selectedVerifiableRows={[]}
        selectedIdSet={new Set()}
        selectedActivityId={null}
        focusedRowIdx={-1}
        bulkVerifying={false}
        openFollowUpByActId={new Map([[baseAct.id, 1]])}
        onSetSelectedIds={vi.fn()}
        onBulkVerifySelected={vi.fn()}
        onVerifyActivity={vi.fn()}
        onSelectActivity={vi.fn()}
        onFixFlagged={vi.fn()}
        getRowTouchHandlers={() => ({})}
        renderFeedCard={() => <div />}
      />,
    );

    expect(screen.getByText('Follow-up Pending')).toBeTruthy();
  });

  it('allows managers/admins to edit a follow-up task via FollowUpTaskModal', async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    const onClose = vi.fn();

    render(
      <FollowUpTaskModal
        open
        source={null}
        editingJobOrder={baseJo}
        orgId="org-1"
        userId="user-head-1"
        operators={[
          { id: 'op-1', full_name: 'Jose Marie Alipala Jr' },
          { id: 'op-2', full_name: 'Rheynante Toledo' },
        ]}
        areas={[{ id: 'area-pl', code: 'PL', name: 'Plant Operations' }]}
        onClose={onClose}
        onCreated={vi.fn()}
        onUpdated={onUpdated}
      />,
    );

    expect(screen.getByText('Edit Follow-Up Task')).toBeTruthy();
    const titleInput = screen.getByLabelText('Task Title *') as HTMLInputElement;
    expect(titleInput.value).toBe(baseJo.title);
    await user.clear(titleInput);
    await user.type(titleInput, 'Replace dosing injector & flush line');

    await user.click(screen.getByRole('button', { name: /\+ Rheynante Toledo/i }));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(updateJobOrderDetailsRowMock).toHaveBeenCalledTimes(1));
    const [, joId, updates] = updateJobOrderDetailsRowMock.mock.calls[0];
    expect(joId).toBe('jo-fu-1');
    expect(updates).toMatchObject({
      title: 'Replace dosing injector & flush line',
      assigned_operator_ids: ['op-1', 'op-2'],
    });
    expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ title: 'Replace dosing injector & flush line' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('supports 2-step Cancel Task from FollowUpTaskModal edit mode', async () => {
    const user = userEvent.setup();
    const onUpdated = vi.fn();
    const onClose = vi.fn();

    render(
      <FollowUpTaskModal
        open
        source={null}
        editingJobOrder={baseJo}
        orgId="org-1"
        userId="user-head-1"
        operators={[{ id: 'op-1', full_name: 'Jose Marie Alipala Jr' }]}
        areas={[{ id: 'area-pl', code: 'PL', name: 'Plant Operations' }]}
        onClose={onClose}
        onCreated={vi.fn()}
        onUpdated={onUpdated}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Cancel Task' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Cancel Task' }));

    await waitFor(() => expect(updateJobOrderStatusRowMock).toHaveBeenCalledTimes(1));
    expect(updateJobOrderStatusRowMock.mock.calls[0][1]).toBe('jo-fu-1');
    expect(updateJobOrderStatusRowMock.mock.calls[0][2]).toEqual({ status: 'cancelled', completed_at: null });
    expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders Edit and 2-step Cancel actions in DetailFollowUpSection for heads/admins', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onCancel = vi.fn();
    const opBy = new Map([['op-1', { full_name: 'Jose Marie Alipala Jr' }]]);

    render(
      <DetailFollowUpSection
        followUps={[baseJo]}
        opBy={opBy}
        canLogActivity
        canManageFollowUp
        onFulfillJobOrder={vi.fn()}
        onEditFollowUp={onEdit}
        onCancelFollowUp={onCancel}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(onEdit).toHaveBeenCalledWith(baseJo);

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Confirm Cancel' }));
    expect(onCancel).toHaveBeenCalledWith(baseJo);
  });

  it('renders JobOrderAttemptsList with attempt count, duration, and Still Down badge', () => {
    const attempt: DailyActivityRow = {
      ...baseAct,
      id: 'act-attempt-1',
      activity_type: 'equipment_repair',
      job_order_id: baseJo.id,
      started_at: '2026-12-14T00:00:00.000Z',
      completed_at: '2026-12-14T00:55:00.000Z',
      details: {
        equipmentName: 'Chlorine Dosing Pump',
        actionTaken: 'Flushed injection tubing; check valve still seized',
        statusAfterRepair: 'Still Down / Needs Parts',
      },
    };
    const opBy = new Map([['op-1', { full_name: 'Jose Marie Alipala Jr' }]]);

    render(<JobOrderAttemptsList attempts={[attempt]} opBy={opBy} />);

    expect(screen.getByText(/1 repair attempt · 55 min logged/)).toBeTruthy();
    expect(screen.getByText('Still Down / Needs Parts')).toBeTruthy();
    expect(screen.getByText(/Flushed injection tubing; check valve still seized/)).toBeTruthy();
  });

  it('supports Direct / Manual Dosing mode inside ChlorineRefillFields', async () => {
    const user = userEvent.setup();
    function Harness() {
      const [fields, setFields] = useState(INITIAL_ACTIVITY_DETAIL_FIELDS);
      return <ChlorineRefillFields fields={fields} setFields={setFields} siteOrWell="Pavia Plant" />;
    }

    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /Direct \/ Manual Dosing \(Channel \/ Tank\)/ }));

    expect(screen.getByLabelText('Target location name *')).toBeTruthy();
    expect(screen.queryByText(/Drum level measured in/)).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Channel Tank' }));
    expect((screen.getByLabelText('Target location name *') as HTMLInputElement).value).toBe('Channel Tank');
  });

  it('shows Still Down alert in MonitorAlertBar and carries over into ShiftHandoversTab', async () => {
    const user = userEvent.setup();
    const onOpenJos = vi.fn();
    const stillDownItem: JobOrderAttemptSummary = {
      jo: baseJo,
      attempts: [baseAct],
      attemptCount: 1,
      totalMinutes: 55,
      latestStatusAfterRepair: 'Still Down / Needs Parts',
      isStillDown: true,
      latestEquipmentName: 'Chlorine Dosing Pump',
    };

    render(
      <>
        <MonitorAlertBar
          isAdmin={false}
          showSetupHealth={false}
          schemaWarning=""
          showPaviaDue={false}
          canLogPavia={false}
          today="2026-12-14"
          onDismissPavia={vi.fn()}
          facilityStatuses={[]}
          myFlagged={[]}
          firstFlaggedReviewer={null}
          onFixFlagged={vi.fn()}
          onShowFlagged={vi.fn()}
          stillDownJobOrders={[stillDownItem]}
          onOpenJobOrders={onOpenJos}
        />
        <ShiftHandoversTab
          orgId="org-1"
          userId="user-op1"
          operatorId="op-1"
          date="2026-12-14"
          canLogHandover
          dateActivities={[baseAct]}
          idleOnDutyCount={0}
          openHighJos={1}
          overduePms={0}
          handovers={[]}
          operators={[{ id: 'op-1', full_name: 'Jose Marie Alipala Jr' }]}
          stationAreas={[{ id: 'area-pl', code: 'PL' }]}
          opBy={new Map([['op-1', { id: 'op-1', full_name: 'Jose Marie Alipala Jr' }]])}
          areaBy={new Map([['area-pl', { id: 'area-pl', code: 'PL' }]])}
          stillDownJobOrders={[stillDownItem]}
          onHandoverCreated={vi.fn()}
          onBannerMsg={vi.fn()}
        />
      </>,
    );

    expect(screen.getByText(/Equipment still down:/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Open Job Orders' }));
    expect(onOpenJos).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Carry Over to Pending Items' }));
    const pendingInput = screen.getByPlaceholderText('Items for incoming shift') as HTMLInputElement;
    expect(pendingInput.value).toContain('[STILL DOWN] JO-202612-001');
  });
});
