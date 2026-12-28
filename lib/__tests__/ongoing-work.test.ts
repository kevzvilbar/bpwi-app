import { it } from 'node:test';
import assert from 'node:assert/strict';
import { outageIntervals } from '../outage-intervals.ts';
import { activeOrders, progressLabel, type WorkOrder } from '../ongoing-work.ts';

const event = (at: string, kind: string, site = 'Pavia Plant') => ({
  id: at, activity_date: at.slice(0,10), completed_at: at + ':00+08:00', site_or_well: site,
  activity_type: 'facility_outage', status: 'verified', details: { outageEvent: kind, outageCause: 'on_genset' },
});
const hour = 3600000;
it('splits generator restoration and ongoing downtime at Manila midnight without duplicating events', () => {
  const rows = [event('2026-01-01T02:00', 'restoration', '  PAVIA   plant'), event('2025-12-31T22:00', 'shutdown'),
    event('2025-12-31T23:00', 'shutdown'), { ...event('2025-12-31T23:15','restoration'), is_sample: true }];
  const now = Date.parse('2026-01-01T04:00:00+08:00');
  const at = Date.parse('2025-12-31T22:00:00+08:00');
  assert.deepEqual(outageIntervals(rows, '2025-12-01','2025-12-31',now), [{ site: 'Pavia Plant', at, ms: 2*hour, ongoing: true }]);
  assert.deepEqual(outageIntervals(rows, '2026-01-01','2026-01-31',now), [{ site: 'Pavia Plant', at, ms: 2*hour, ongoing: false }]);
  assert.equal(outageIntervals(rows.slice(1), '2026-01-01','2026-01-31',now)[0].ms, 4*hour);
});

it('keeps open attempts and follow-ups separate from verified or cancelled work', () => {
  const order = (status: WorkOrder['status']): WorkOrder => ({
    status, id: 'jo', title: 'Repair', jo_number: 'JO-1', source_activity_id: 'a', site_or_well: 'Pavia', assigned_operator_ids: [],
  });
  assert.equal(progressLabel([order('pending'),order('completed')]), 'Ongoing · Follow-up issued');
  assert.equal(progressLabel([order('submitted')]), 'Awaiting verification');
  assert.deepEqual(activeOrders([order('cancelled'),order('completed'),order('in_progress')]), [order('in_progress')]);
});
