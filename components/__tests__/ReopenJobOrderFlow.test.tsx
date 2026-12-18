import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DetailFollowUpSection from '@/components/activities/DetailFollowUpSection';
import ReopenJobOrderModal from '@/components/activities/ReopenJobOrderModal';
import JobOrdersTab from '@/components/JobOrdersTab';
import type { JobOrderRow } from '@/lib/activity-types';

const createJobOrderRowMock = vi.fn();
const updateJobOrderStatusRowMock = vi.fn();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({}),
}));

vi.mock('@/lib/field-ops-api', () => ({
  createJobOrderRow: (...args: unknown[]) => createJobOrderRowMock(...args),
  updateJobOrderDetailsRow: vi.fn(),
  updateJobOrderStatusRow: (...args: unknown[]) => updateJobOrderStatusRowMock(...args),
}));

const completedJo: JobOrderRow = {
  id: 'jo-closed-1',
  organization_id: 'org-1',
  jo_number: 'JO-2026-090',
  title: 'Declog chlorine dosing pump bleed valve',
  priority: 'high',
  activity_type: 'equipment_repair',
  area_code_id: 'area-wb',
  site_or_well: 'Wakeboard Plant',
  block_lot: null,
  account_number: null,
  account_name: null,
  contact_number: null,
  description: 'Bleed valve jammed.',
  assigned_operator_ids: ['op-1'],
  status: 'completed',
  deadline: null,
  estimated_hours: 4,
  completed_at: '2026-12-14T11:00:00.000Z',
  tat_justification: null,
  source_activity_id: 'act-1',
  created_by: 'u-admin',
  is_sample: false,
  sample_expires_at: null,
  created_at: '2026-12-14T08:00:00.000Z',
  updated_at: '2026-12-14T11:00:00.000Z',
};

describe('Reopen Job Order flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows Reopen JO on closed Follow-up Tasks only when canManageFollowUp is true', async () => {
    const user = userEvent.setup();
    const onReopen = vi.fn();
    const opBy = new Map([['op-1', { full_name: 'Jose Marie Alipala Jr' }]]);

    const { rerender } = render(
      <DetailFollowUpSection
        followUps={[completedJo]}
        opBy={opBy}
        canLogActivity={true}
        canManageFollowUp={false}
        onFulfillJobOrder={vi.fn()}
        onReopenFollowUp={onReopen}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Reopen JO' })).not.toBeInTheDocument();

    rerender(
      <DetailFollowUpSection
        followUps={[completedJo]}
        opBy={opBy}
        canLogActivity={true}
        canManageFollowUp={true}
        onFulfillJobOrder={vi.fn()}
        onReopenFollowUp={onReopen}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Reopen JO' }));
    expect(onReopen).toHaveBeenCalledWith(completedJo);
  });

  it('shows Reopen JO in JobOrdersTab for admin/manager on completed JOs and hides it for operator', async () => {
    const user = userEvent.setup();
    const onReopen = vi.fn();
    const sharedProps = {
      orgId: 'org-1',
      userId: 'u-admin',
      canDispatchJobOrders: true,
      canLogActivity: true,
      joFilter: 'completed' as const,
      onChangeJoFilter: vi.fn(),
      filteredJobOrders: [completedJo],
      operators: [{ id: 'op-1', full_name: 'Jose Marie Alipala Jr' }],
      stationAreas: [{ id: 'area-wb', code: 'WB', name: 'Wakeboard Plant' }],
      opBy: new Map([['op-1', { id: 'op-1', full_name: 'Jose Marie Alipala Jr' }]]),
      areaBy: new Map([['area-wb', { id: 'area-wb', code: 'WB', name: 'Wakeboard Plant' }]]),
      onJobOrderCreated: vi.fn(),
      onJobOrderUpdated: vi.fn(),
      onFulfillJobOrder: vi.fn(),
      onPrintJobOrder: vi.fn(),
      onReopenJobOrder: onReopen,
      onBannerMsg: vi.fn(),
    };

    const { rerender } = render(<JobOrdersTab {...sharedProps} role="operator" canDispatchJobOrders={false} />);
    expect(screen.queryByRole('button', { name: 'Reopen JO' })).not.toBeInTheDocument();

    rerender(<JobOrdersTab {...sharedProps} role="admin" />);
    await user.click(screen.getByRole('button', { name: 'Reopen JO' }));
    expect(onReopen).toHaveBeenCalledWith(completedJo);
  });

  it('submits In Progress reopen patch with reason via ReopenJobOrderModal', async () => {
    const user = userEvent.setup();
    const reopenedJo: JobOrderRow = {
      ...completedJo,
      status: 'in_progress',
      completed_at: null,
    };
    updateJobOrderStatusRowMock.mockResolvedValue({ data: reopenedJo, error: null });
    const onReopened = vi.fn();
    const onClose = vi.fn();

    render(
      <ReopenJobOrderModal
        jobOrder={completedJo}
        attemptCount={2}
        reopenedByName="Kevin Vilbar"
        onClose={onClose}
        onReopened={onReopened}
      />,
    );

    expect(screen.getByRole('button', { name: 'Reopen as In Progress' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Reason for reopening (optional)'), 'Closed by mistake — still leaking');
    await user.click(screen.getByRole('button', { name: 'Reopen as In Progress' }));

    await waitFor(() => expect(updateJobOrderStatusRowMock).toHaveBeenCalledTimes(1));
    const [, joId, patch] = updateJobOrderStatusRowMock.mock.calls[0];
    expect(joId).toBe('jo-closed-1');
    expect(patch.status).toBe('in_progress');
    expect(patch.completed_at).toBeNull();
    expect(patch.verified_signature_data).toBeNull();
    expect(patch.description).toContain('Bleed valve jammed.');
    expect(patch.description).toContain('by Kevin Vilbar: Closed by mistake — still leaking]');
    expect(onReopened).toHaveBeenCalledWith(reopenedJo);
    expect(onClose).toHaveBeenCalled();
  });

  it('defaults JobOrdersTab to List view, toggles to Cards, enforces Submit vs Verify & Close, and supports manual JO Number', async () => {
    const user = userEvent.setup();
    const submittedJo: JobOrderRow = { ...completedJo, id: 'jo-sub-1', jo_number: 'JO-2026-099', status: 'submitted' };
    const openJo: JobOrderRow = { ...completedJo, id: 'jo-open-1', jo_number: 'JO-2026-088', status: 'in_progress', completed_at: null };
    const createdManualJo: JobOrderRow = { ...openJo, id: 'jo-man-1', jo_number: 'JO-CUSTOM-77', title: 'Replace Valve' };
    createJobOrderRowMock.mockResolvedValue({ data: createdManualJo, error: null });
    const onJoCreated = vi.fn();

    const baseProps = {
      orgId: 'org-1',
      userId: 'u-op',
      canDispatchJobOrders: true,
      canLogActivity: true,
      joFilter: 'open' as const,
      onChangeJoFilter: vi.fn(),
      filteredJobOrders: [openJo, submittedJo],
      operators: [{ id: 'op-1', full_name: 'Jose Marie Alipala Jr' }],
      stationAreas: [{ id: 'area-wb', code: 'WB', name: 'Wakeboard Plant' }],
      opBy: new Map([['op-1', { id: 'op-1', full_name: 'Jose Marie Alipala Jr' }]]),
      areaBy: new Map([['area-wb', { id: 'area-wb', code: 'WB', name: 'Wakeboard Plant' }]]),
      onJobOrderCreated: onJoCreated,
      onJobOrderUpdated: vi.fn(),
      onFulfillJobOrder: vi.fn(),
      onPrintJobOrder: vi.fn(),
      onBannerMsg: vi.fn(),
    };

    const { rerender } = render(<JobOrdersTab {...baseProps} role="operator" canDispatchJobOrders={false} />);
    expect(screen.getByRole('region', { name: 'Job orders list' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Submit JO' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Complete JO' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Verify & Close' })).not.toBeInTheDocument();

    // Filter counts render, Switch to Cards view via pill toggle, and check supervisor Verify & Close / Return + manual JO Number
    rerender(<JobOrdersTab {...baseProps} joCounts={{ open: 2, submitted: 1, completed: 0, all: 2 }} role="scheduler" userId="u-sched" canDispatchJobOrders={false} />);
    expect(screen.queryByRole('button', { name: 'Bulk Import' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Dispatch Job Order' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Open (2)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'For Verification (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verify & Close' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Return' })).toBeInTheDocument();

    // Secondary actions live inside the ⋯ menu on List rows
    await user.click(screen.getByRole('button', { name: 'More actions for JO-2026-088' }));
    expect(screen.getByRole('menuitem', { name: 'Print JO' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cards' }));
    expect(screen.queryByRole('region', { name: 'Job orders list' })).not.toBeInTheDocument();

    rerender(<JobOrdersTab {...baseProps} role="admin" userId="u-admin" />);
    await user.click(screen.getByRole('button', { name: '+ Dispatch Job Order' }));
    await user.type(screen.getByLabelText('Job Title *'), 'Replace Valve');
    await user.type(screen.getByLabelText('JO Number (optional)'), 'JO-CUSTOM-77');
    await user.click(screen.getByRole('button', { name: 'Dispatch JO' }));

    await waitFor(() => expect(createJobOrderRowMock).toHaveBeenCalledTimes(1));
    expect(createJobOrderRowMock.mock.calls[0][1].jo_number).toBe('JO-CUSTOM-77');
    expect(onJoCreated).toHaveBeenCalledWith(createdManualJo);
  });
});
