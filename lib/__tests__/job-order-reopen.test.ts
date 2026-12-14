import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyActivityReviewToJobOrders,
  buildReopenJobOrderPatch,
  canDirectCloseJobOrder,
  canOperatorSubmitJobOrder,
  canReopenJobOrder,
  canVerifyJobOrder,
  isOpenJobOrderStatus,
} from '../job-order-reopen.ts';
import type { JobOrderRow } from '../activity-types.ts';

describe('job-order-reopen helpers', () => {
  it('allows only admin and department head (manager) to reopen completed or cancelled JOs', () => {
    const completedReal = { status: 'completed' as const, is_sample: false, created_by: 'u-admin' };
    const cancelledReal = { status: 'cancelled' as const, is_sample: false, created_by: 'u-admin' };
    const ownSample = { status: 'completed' as const, is_sample: true, created_by: 'u-mgr' };
    const otherSample = { status: 'completed' as const, is_sample: true, created_by: 'u-other' };

    assert.equal(canReopenJobOrder(completedReal, 'admin', 'u-admin'), true);
    assert.equal(canReopenJobOrder(cancelledReal, 'admin', 'u-admin'), true);
    assert.equal(canReopenJobOrder(completedReal, 'manager', 'u-mgr'), true);
    assert.equal(canReopenJobOrder(ownSample, 'manager', 'u-mgr'), true);
    assert.equal(canReopenJobOrder(otherSample, 'manager', 'u-mgr'), false);

    for (const role of ['operator', 'scheduler', 'viewer', null, undefined]) {
      assert.equal(canReopenJobOrder(completedReal, role, 'u-op'), false, String(role));
    }

    assert.equal(canReopenJobOrder({ status: 'pending', is_sample: false, created_by: 'u-admin' }, 'admin', 'u-admin'), false);
    assert.equal(canReopenJobOrder({ status: 'in_progress', is_sample: false, created_by: 'u-admin' }, 'admin', 'u-admin'), false);
  });

  it('builds patch resetting completed_at and signature, picking in_progress when attempts > 0 or pending otherwise', () => {
    const fixedNow = new Date('2026-12-14T12:30:00.000Z'); // 8:30 PM Manila
    const noReason = buildReopenJobOrderPatch({ description: 'Original instructions' }, { attemptCount: 0, now: fixedNow });
    assert.deepEqual(noReason, {
      status: 'pending',
      completed_at: null,
      verified_signature_data: null,
    });

    const withReason = buildReopenJobOrderPatch(
      { description: 'Original instructions' },
      { reason: 'Pump still leaking', attemptCount: 2, reopenedByName: 'Kevin Vilbar', now: fixedNow },
    );
    assert.equal(withReason.status, 'in_progress');
    assert.equal(withReason.completed_at, null);
    assert.equal(withReason.verified_signature_data, null);
    assert.match(withReason.description ?? '', /^Original instructions\n\[Reopened Dec 14, 8:30 PM by Kevin Vilbar: Pump still leaking\]$/);

    const blankDesc = buildReopenJobOrderPatch(
      { description: null },
      { reason: '  Not resolved yet  ', attemptCount: 1, now: fixedNow },
    );
    assert.match(blankDesc.description ?? '', /^\[Reopened Dec 14, 8:30 PM: Not resolved yet\]$/);
  });

  it('checks open, submit, verify, and direct-close permissions by role', () => {
    assert.equal(isOpenJobOrderStatus('pending'), true);
    assert.equal(isOpenJobOrderStatus('in_progress'), true);
    assert.equal(isOpenJobOrderStatus('submitted'), true);
    assert.equal(isOpenJobOrderStatus('completed'), false);
    assert.equal(isOpenJobOrderStatus('cancelled'), false);

    const openReal = { status: 'in_progress' as const, is_sample: false, created_by: 'u-admin' };
    const submittedReal = { status: 'submitted' as const, is_sample: false, created_by: 'u-admin' };

    assert.equal(canOperatorSubmitJobOrder(openReal, 'operator'), true);
    assert.equal(canOperatorSubmitJobOrder(openReal, 'admin'), false);
    assert.equal(canOperatorSubmitJobOrder({ ...openReal, is_sample: true }, 'operator'), false);

    assert.equal(canDirectCloseJobOrder(openReal, 'operator', false, 'u-op'), false);
    assert.equal(canDirectCloseJobOrder(openReal, 'scheduler', false, 'u-sched'), false);
    assert.equal(canDirectCloseJobOrder(openReal, 'admin', false, 'u-admin'), true);
    assert.equal(canDirectCloseJobOrder(openReal, 'manager', false, 'u-mgr'), true);

    assert.equal(canVerifyJobOrder(submittedReal, 'admin', 'u-admin'), true);
    assert.equal(canVerifyJobOrder(submittedReal, 'manager', 'u-mgr'), true);
    assert.equal(canVerifyJobOrder(submittedReal, 'scheduler', 'u-sched'), true);
    assert.equal(canVerifyJobOrder(submittedReal, 'operator', 'u-op'), false);
    assert.equal(canVerifyJobOrder(openReal, 'admin', 'u-admin'), false);
  });

  it('syncs linked Job Orders in memory when activities are verified, flagged, or undone', () => {
    const baseJo = (id: string, status: JobOrderRow['status']): JobOrderRow => ({
      id,
      organization_id: 'org-1',
      jo_number: `JO-${id}`,
      title: 'Repair',
      activity_type: 'equipment_repair',
      priority: 'high',
      area_code_id: null,
      site_or_well: 'Wakeboard Plant',
      block_lot: null,
      account_number: null,
      account_name: null,
      contact_number: null,
      description: null,
      assigned_operator_ids: ['op-1'],
      status,
      deadline: null,
      estimated_hours: 24,
      completed_at: status === 'in_progress' ? null : '2026-12-14T10:00:00Z',
      tat_justification: null,
      source_activity_id: null,
      created_by: 'u-admin',
      is_sample: false,
      sample_expires_at: null,
      created_at: '2026-12-14T08:00:00Z',
      updated_at: '2026-12-14T10:00:00Z',
    });

    const verified = applyActivityReviewToJobOrders(
      [baseJo('sub', 'submitted'), baseJo('still', 'in_progress')],
      [
        { job_order_id: 'sub', status: 'verified', is_sample: false, completed_at: '2026-12-14T10:00:00Z', verified_signature_data: 'sig-1' },
        { job_order_id: 'still', status: 'verified', is_sample: false, completed_at: '2026-12-14T10:00:00Z', verified_signature_data: 'sig-1' },
      ],
    );
    assert.equal(verified[0].status, 'completed');
    assert.equal(verified[0].verified_signature_data, 'sig-1');
    assert.equal(verified[1].status, 'in_progress');

    const flagged = applyActivityReviewToJobOrders(
      [baseJo('sub', 'submitted')],
      [{ job_order_id: 'sub', status: 'flagged', is_sample: false, completed_at: '2026-12-14T10:00:00Z', verified_signature_data: null }],
    );
    assert.equal(flagged[0].status, 'in_progress');
    assert.equal(flagged[0].completed_at, null);

    const undone = applyActivityReviewToJobOrders(
      [baseJo('done', 'completed')],
      [{ job_order_id: 'done', status: 'submitted', is_sample: false, completed_at: '2026-12-14T10:00:00Z', verified_signature_data: null }],
    );
    assert.equal(undone[0].status, 'submitted');
    assert.equal(undone[0].verified_signature_data, null);
  });
});
