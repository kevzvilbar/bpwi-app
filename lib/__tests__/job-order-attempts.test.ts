import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJobOrderAttemptsMap,
  computeAttemptDurationMinutes,
  formatHandoverStillDownLines,
  shouldKeepJobOrderOpenByDefault,
  summarizeOpenStillDownJobOrders,
} from '../job-order-attempts.ts';
import type { DailyActivityRow, JobOrderRow } from '../activity-types.ts';

function makeAttemptAct(id: string, overrides: Partial<DailyActivityRow> = {}): DailyActivityRow {
  return {
    id,
    organization_id: 'org-1',
    activity_date: '2026-12-14',
    logged_by: 'user-op1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: 'shift-day',
    area_code_id: 'area-pl',
    site_or_well: 'Pavia Plant',
    block_lot: null,
    activity_type: 'equipment_repair',
    pm_task_id: null,
    job_order_id: 'jo-1',
    status: 'submitted',
    started_at: '2026-12-14T08:00:00.000Z',
    completed_at: '2026-12-14T08:55:00.000Z',
    gps_lat: null,
    gps_lng: null,
    notes: 'Replaced check valve seal; still clogged upstream.',
    details: {
      equipmentName: 'Chlorine Dosing Pump #1',
      statusAfterRepair: 'Still Down / Needs Parts',
    },
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    is_sample: false,
    created_at: '2026-12-14T08:55:00.000Z',
    updated_at: '2026-12-14T08:55:00.000Z',
    ...overrides,
  };
}

function makeJo(id: string, overrides: Partial<JobOrderRow> = {}): JobOrderRow {
  return {
    id,
    organization_id: 'org-1',
    jo_number: 'JO-202612-001',
    title: 'Declog chlorine dosing pump',
    activity_type: 'equipment_repair',
    priority: 'high',
    area_code_id: 'area-pl',
    site_or_well: 'Pavia Plant',
    block_lot: null,
    account_number: null,
    account_name: null,
    contact_number: null,
    description: 'Dosing line blocked',
    assigned_operator_ids: ['op-1'],
    deadline: null,
    estimated_hours: 24,
    status: 'in_progress',
    source_activity_id: 'act-src',
    tat_justification: null,
    created_by: 'user-head',
    completed_at: null,
    is_sample: false,
    created_at: '2026-12-14T07:00:00.000Z',
    updated_at: '2026-12-14T08:55:00.000Z',
    ...overrides,
  };
}

describe('job_order_attempts helpers', () => {
  it('defaults Keep JO Open to true only when equipment_repair is Still Down / Needs Parts', () => {
    assert.equal(shouldKeepJobOrderOpenByDefault('equipment_repair', 'Still Down / Needs Parts'), true);
    assert.equal(shouldKeepJobOrderOpenByDefault('equipment_repair', 'Operational'), false);
    assert.equal(shouldKeepJobOrderOpenByDefault('chlorine_refill', 'Still Down / Needs Parts'), false);
  });

  it('computes attempt durations in minutes safely', () => {
    const act = makeAttemptAct('a1');
    assert.equal(computeAttemptDurationMinutes(act), 55);
    assert.equal(computeAttemptDurationMinutes({ started_at: null, completed_at: null }), 0);
  });

  it('groups attempts per job order newest-first and ignores sample logs', () => {
    const earlier = makeAttemptAct('a1', { completed_at: '2026-12-14T08:00:00.000Z' });
    const later = makeAttemptAct('a2', { completed_at: '2026-12-14T10:00:00.000Z' });
    const sample = makeAttemptAct('a-sample', { is_sample: true });
    const map = buildJobOrderAttemptsMap([earlier, later, sample]);

    assert.deepEqual(map.get('jo-1')?.map((x) => x.id), ['a2', 'a1']);
  });

  it('summarizes open Still Down job orders and formats handover lines', () => {
    const joOpen = makeJo('jo-1');
    const joResolved = makeJo('jo-2', { jo_number: 'JO-202612-002' });
    const summary = summarizeOpenStillDownJobOrders(
      [joOpen, joResolved],
      [
        makeAttemptAct('a1'),
        makeAttemptAct('a2', {
          job_order_id: 'jo-2',
          details: { equipmentName: 'Booster Pump', statusAfterRepair: 'Operational' },
        }),
      ],
    );

    assert.equal(summary.length, 1);
    assert.equal(summary[0].jo.id, 'jo-1');
    assert.equal(summary[0].attemptCount, 1);
    assert.equal(summary[0].totalMinutes, 55);

    const lines = formatHandoverStillDownLines(summary);
    assert.deepEqual(lines, [
      '[STILL DOWN] JO-202612-001 · Chlorine Dosing Pump #1 at Pavia Plant (1 attempt, 55 min) — Declog chlorine dosing pump',
    ]);
  });
});
