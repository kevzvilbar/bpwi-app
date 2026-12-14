import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildReopenJobOrderPatch, canReopenJobOrder } from '../job-order-reopen.ts';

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
});
