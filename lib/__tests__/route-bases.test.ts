import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBaseOperatorReassignments,
  isMissingRouteBasesTableError,
  resolveOperatorBase,
  type RouteBaseRow,
} from '../route-bases.ts';
import { summarizeTeamFootprints } from '../route-footprints.ts';
import type { DailyActivityRow } from '../activity-types.ts';

const BASES: RouteBaseRow[] = [
  {
    id: 'base-pavia',
    name: 'Pavia Plant',
    lat: 10.7751,
    lng: 122.5432,
    is_default: true,
    operator_ids: ['op-a'],
    sort_order: 0,
  },
  {
    id: 'base-wake',
    name: 'Wakeboard Plant',
    lat: 10.761,
    lng: 122.518,
    is_default: false,
    operator_ids: ['op-b'],
    sort_order: 1,
  },
];

describe('resolveOperatorBase', () => {
  it('resolves assigned group base for op-a and op-b, and falls back to default for unassigned op-c', () => {
    const resA = resolveOperatorBase('op-a', BASES);
    assert.equal(resA.matchKind, 'assigned');
    assert.equal(resA.matchedBaseId, 'base-pavia');
    assert.equal(resA.base?.label, 'Pavia Plant');

    const resB = resolveOperatorBase('op-b', BASES);
    assert.equal(resB.matchKind, 'assigned');
    assert.equal(resB.matchedBaseId, 'base-wake');
    assert.equal(resB.base?.label, 'Wakeboard Plant');

    const resC = resolveOperatorBase('op-c', BASES);
    assert.equal(resC.matchKind, 'default');
    assert.equal(resC.matchedBaseId, 'base-pavia');
    assert.equal(resC.base?.label, 'Pavia Plant');
  });

  it('respects disabled toggle, explicit override, "none" override, and local browser fallback', () => {
    assert.equal(resolveOperatorBase('op-a', BASES, { enabled: false }).matchKind, 'none');
    assert.equal(resolveOperatorBase('op-a', BASES, { overrideBaseId: 'none' }).matchKind, 'none');

    const overridden = resolveOperatorBase('op-a', BASES, { overrideBaseId: 'base-wake' });
    assert.equal(overridden.matchKind, 'override');
    assert.equal(overridden.base?.label, 'Wakeboard Plant');

    const localFallback = resolveOperatorBase('op-a', [], {
      fallbackBase: { enabled: true, label: 'Local HQ', lat: 10.72, lng: 122.56 },
    });
    assert.equal(localFallback.matchKind, 'local_fallback');
    assert.equal(localFallback.base?.label, 'Local HQ');
  });
});

describe('computeBaseOperatorReassignments & error detection', () => {
  it('deduplicates target operator IDs and removes reassigned operators from previous bases', () => {
    const res = computeBaseOperatorReassignments(BASES, 'base-wake', ['op-b', 'op-a', 'op-a']);
    assert.deepEqual(res.targetOperatorIds, ['op-b', 'op-a']);
    assert.deepEqual(res.updatedOthers, [{ id: 'base-pavia', operator_ids: [] }]);
  });

  it('detects missing route_bases table errors safely', () => {
    assert.equal(isMissingRouteBasesTableError({ code: '42P01', message: 'relation "route_bases" does not exist' }), true);
    assert.equal(isMissingRouteBasesTableError({ code: 'PGRST205', message: 'Could not find the table public.route_bases' }), true);
    assert.equal(isMissingRouteBasesTableError({ code: '23505', message: 'duplicate key' }), false);
  });
});

describe('summarizeTeamFootprints with per-operator bases', () => {
  it('computes distinct round-trip straight-line distances using each operator group base', () => {
    const baseAct: DailyActivityRow = {
      id: 'act-1',
      organization_id: 'org-1',
      activity_date: '2026-12-02',
      logged_by: 'u-1',
      lead_operator_id: 'op-a',
      crew_operator_ids: [],
      shift_type_id: null,
      area_code_id: null,
      site_or_well: 'Pavia Tank',
      block_lot: null,
      activity_type: 'pump_monitoring',
      pm_task_id: null,
      job_order_id: null,
      status: 'submitted',
      started_at: '2026-12-02T01:00:00Z',
      completed_at: '2026-12-02T02:00:00Z',
      gps_lat: 10.7751,
      gps_lng: 122.5432,
      notes: null,
      details: {},
      photo_urls: [],
      photo_storage_paths: [],
      photos_expires_at: null,
      photos_purged_at: null,
      verified_by: null,
      verified_at: null,
      review_note: null,
      created_at: '2026-12-02T02:00:00Z',
      updated_at: '2026-12-02T02:00:00Z',
    };

    const acts: DailyActivityRow[] = [
      // op-a is right next to Pavia Plant (~0m)
      { ...baseAct, id: 'act-a', lead_operator_id: 'op-a', gps_lat: 10.7751, gps_lng: 122.5432 },
      // op-b is right next to Wakeboard Plant (~0m)
      { ...baseAct, id: 'act-b', lead_operator_id: 'op-b', gps_lat: 10.761, gps_lng: 122.518 },
    ];

    const team = summarizeTeamFootprints(
      acts,
      [
        { id: 'op-a', full_name: 'Alice', position: null },
        { id: 'op-b', full_name: 'Bob', position: null },
      ],
      {
        date: '2026-12-02',
        includeCrew: true,
        resolveBaseHq: (opId) => resolveOperatorBase(opId, BASES).base,
      },
    );

    assert.equal(team[0].straightLineMeters, 0);
    assert.equal(team[1].straightLineMeters, 0);
  });
});
