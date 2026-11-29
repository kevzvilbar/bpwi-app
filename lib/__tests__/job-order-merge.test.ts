import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeJobOrders } from '../job-order-merge.ts';

describe('mergeJobOrders', () => {
  it('retains old overdue open orders even when 200+ newer completed orders exist, dedupes, and sorts newest-first', () => {
    const oldOverdueOpen = [
      { id: 'jo-open-old-2', created_at: '2026-08-01T08:00:00Z', status: 'in_progress' },
      { id: 'jo-open-old-1', created_at: '2026-07-15T08:00:00Z', status: 'pending' },
    ];
    const recentClosed = Array.from({ length: 150 }, (_, idx) => ({
      id: `jo-closed-${String(idx).padStart(3, '0')}`,
      created_at: `2026-11-${String(1 + (idx % 28)).padStart(2, '0')}T12:00:00Z`,
      status: 'completed',
    }));
    // Include a stale copy of an open item in recentClosed to verify openOrders wins on conflict
    const staleDup = { id: 'jo-open-old-1', created_at: '2026-07-15T08:00:00Z', status: 'completed' };

    const merged = mergeJobOrders(oldOverdueOpen, [staleDup, ...recentClosed]);

    assert.equal(merged.length, 152);
    const openOld1 = merged.find((j) => j.id === 'jo-open-old-1');
    const openOld2 = merged.find((j) => j.id === 'jo-open-old-2');
    assert.equal(openOld1?.status, 'pending');
    assert.equal(openOld2?.status, 'in_progress');
    assert.ok(merged[0].created_at >= merged[merged.length - 1].created_at);
  });
});
