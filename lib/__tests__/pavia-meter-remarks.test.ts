import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getActiveRemarksForDate,
  getBrokenMeterRemarks,
  getOpenRemarksByMeter,
  isMissingPaviaRemarksColumnError,
  isMissingPaviaRemarksTableError,
  isRepairableRemarkStatus,
  isRemarkActiveOnDate,
  listPaviaMeterOptions,
  PAVIA_METER_REMARK_STATUS_LABELS,
  PAVIA_METER_REMARK_STATUS_OPTIONS,
  resolvePaviaMeterShortLabel,
  suggestedRemarkStatusForFlag,
  type PaviaMeterRemarkRow,
} from '../pavia-meter-remarks.ts';
import { confirmPaviaMeterRemark, fetchPaviaMeterRemarks } from '../pavia-meter-remarks-api.ts';
import type { SupabaseClient } from '@supabase/supabase-js';

function mkRemark(over: Partial<PaviaMeterRemarkRow> = {}): PaviaMeterRemarkRow {
  return {
    id: 'rem-1',
    organization_id: 'org-1',
    meter_key: 'distribution_m3',
    remark_date: '2026-12-08',
    status: 'stuck',
    note: 'Impeller stopped advancing',
    confirmed_by: 'u-head',
    confirmed_at: '2026-12-08T09:00:00Z',
    resolved_at: null,
    resolved_by: null,
    resolved_via: null,
    resolved_activity_id: null,
    resolved_reading_id: null,
    resolution_note: null,
    created_at: '2026-12-08T09:00:00Z',
    updated_at: '2026-12-08T09:00:00Z',
    ...over,
  };
}

describe('pavia-meter-remarks pure helpers', () => {
  it('exposes the 4 required remark statuses and marks only Stuck and Damaged as repairable', () => {
    assert.deepEqual(
      PAVIA_METER_REMARK_STATUS_OPTIONS.map((o) => o.label),
      ['Stuck', 'Damaged', 'Reading error', 'No flow'],
    );
    assert.equal(PAVIA_METER_REMARK_STATUS_LABELS.stuck, 'Stuck');
    assert.equal(PAVIA_METER_REMARK_STATUS_LABELS.damaged, 'Damaged');
    assert.equal(PAVIA_METER_REMARK_STATUS_LABELS.reading_error, 'Reading error');
    assert.equal(PAVIA_METER_REMARK_STATUS_LABELS.no_flow, 'No flow');

    assert.equal(isRepairableRemarkStatus('stuck'), true);
    assert.equal(isRepairableRemarkStatus('damaged'), true);
    assert.equal(isRepairableRemarkStatus('reading_error'), false);
    assert.equal(isRepairableRemarkStatus('no_flow'), false);
  });

  it('suggests Stuck for stuck flags and Reading error for unusual flags', () => {
    assert.equal(suggestedRemarkStatusForFlag('stuck'), 'stuck');
    assert.equal(suggestedRemarkStatusForFlag('unusual'), 'reading_error');
  });

  it('keeps an open remark active on its remark_date and all later days, and keeps a resolved one only on the days it covered', () => {
    const open = mkRemark({ remark_date: '2026-12-08', resolved_at: null });
    assert.equal(isRemarkActiveOnDate(open, '2026-12-07'), false);
    assert.equal(isRemarkActiveOnDate(open, '2026-12-08'), true);
    assert.equal(isRemarkActiveOnDate(open, '2026-12-09'), true);
    assert.equal(isRemarkActiveOnDate(open, '2026-12-11'), true);

    const resolved = mkRemark({
      id: 'rem-2',
      meter_key: 'intake_raw_m3',
      remark_date: '2026-12-08',
      resolved_at: '2026-12-10T04:00:00Z',
      resolved_via: 'plant_meter_repair',
    });
    assert.equal(isRemarkActiveOnDate(resolved, '2026-12-08'), true);
    assert.equal(isRemarkActiveOnDate(resolved, '2026-12-10'), false);
    // `resolved_on` wins over the timestamp; the timestamp is read as a Manila date.
    assert.equal(isRemarkActiveOnDate({ ...resolved, resolved_on: '2026-12-09' }, '2026-12-09'), false);
    assert.equal(isRemarkActiveOnDate({ ...resolved, resolved_at: '2026-12-10T17:00:00Z' }, '2026-12-10'), true);

    const activeOn10 = getActiveRemarksForDate([open, resolved], '2026-12-10');
    assert.deepEqual(activeOn10.map((r) => r.id), ['rem-1']);

    const openMap = getOpenRemarksByMeter([open, resolved]);
    assert.equal(openMap.size, 1);
    assert.equal(openMap.get('distribution_m3')?.id, 'rem-1');
    assert.equal(openMap.get('intake_raw_m3'), undefined);
  });

  it('lists built-in and active custom Pavia meters and resolves short labels', () => {
    const options = listPaviaMeterOptions({
      power_meter_multiplier: 1,
      target_reading_time: '08:00:00',
      min_recovery_pct: 75,
      max_specific_energy_kwh_m3: 1,
      max_product_turbidity_ntu: 1,
      max_clarifier_loss_pct: 15,
      max_pac_dose_mg_l: 60,
      custom_meters: [
        { key: 'bypass_m3', name: 'Bypass Line Meter', shortLabel: 'Bypass', unit: 'm³', isActive: true, sortOrder: 1 },
        { key: 'old_m3', name: 'Decommissioned', unit: 'm³', isActive: false, sortOrder: 2 },
      ],
    });
    assert.ok(options.some((o) => o.key === 'distribution_m3'));
    assert.ok(options.some((o) => o.key === 'bypass_m3' && o.shortLabel === 'Bypass'));
    assert.ok(!options.some((o) => o.key === 'old_m3'));
    assert.equal(resolvePaviaMeterShortLabel('distribution_m3'), 'Distribution');
  });

  it('distinguishes missing table errors from missing resolution_note column and RLS errors', () => {
    assert.equal(isMissingPaviaRemarksTableError({ code: '42P01', message: 'relation "pavia_meter_remarks" does not exist' }), true);
    assert.equal(isMissingPaviaRemarksTableError({ code: 'PGRST205', message: 'Could not find the table' }), true);
    assert.equal(isMissingPaviaRemarksTableError({ code: '42501', message: 'permission denied for table pavia_meter_remarks' }), false);
    assert.equal(isMissingPaviaRemarksTableError({ code: '42703', message: 'column pavia_meter_remarks.resolution_note does not exist' }), false);

    assert.equal(isMissingPaviaRemarksColumnError({ code: '42703', message: 'column pavia_meter_remarks.resolution_note does not exist' }), true);
    assert.equal(isMissingPaviaRemarksColumnError({ message: 'column pavia_meter_remarks.resolution_note does not exist' }), true);
    assert.equal(isMissingPaviaRemarksColumnError({ code: '42501', message: 'permission denied' }), false);
  });

  it('retries confirmPaviaMeterRemark and fetchPaviaMeterRemarks without resolution_note on draft schema', async () => {
    const savedRow = {
      id: 'rem-draft-1',
      organization_id: 'org-1',
      meter_key: 'intake_raw_m3',
      remark_date: '2026-12-03',
      status: 'damaged',
      note: 'Waiting for new meter requested',
      confirmed_by: 'u-head',
      confirmed_at: '2026-12-11T02:50:00Z',
      resolved_at: null,
      resolved_by: null,
      resolved_via: null,
      resolved_activity_id: null,
      resolved_reading_id: null,
      created_at: '2026-12-11T02:50:00Z',
      updated_at: '2026-12-11T02:50:00Z',
    };

    const fakeSb = {
      from() {
        return {
          select(cols: string) {
            return {
              order() {
                return {
                  order() {
                    return {
                      async limit() {
                        if (cols.includes('resolution_note')) {
                          return { data: null, error: { code: '42703', message: 'column pavia_meter_remarks.resolution_note does not exist' } };
                        }
                        return { data: [savedRow], error: null };
                      },
                    };
                  },
                };
              },
            };
          },
          insert() {
            return {
              select(cols: string) {
                return {
                  async single() {
                    if (cols.includes('resolution_note')) {
                      return { data: null, error: { code: '42703', message: 'column pavia_meter_remarks.resolution_note does not exist' } };
                    }
                    return { data: savedRow, error: null };
                  },
                };
              },
            };
          },
        };
      },
    } as unknown as SupabaseClient;

    const fetched = await fetchPaviaMeterRemarks(fakeSb);
    assert.equal(fetched.error, null);
    assert.equal(fetched.tableMissing, false);
    assert.equal(fetched.data.length, 1);
    assert.equal(fetched.data[0].resolution_note, null);

    const confirmed = await confirmPaviaMeterRemark(fakeSb, {
      organizationId: 'org-1',
      meterKey: 'intake_raw_m3',
      remarkDate: '2026-12-03',
      status: 'damaged',
      note: 'Waiting for new meter requested',
      confirmedBy: 'u-head',
    });
    assert.equal(confirmed.error, null);
    assert.equal(confirmed.data?.id, 'rem-draft-1');
    assert.equal(confirmed.data?.resolution_note, null);
  });
});

describe('getBrokenMeterRemarks', () => {
  it('keeps open Stuck and Damaged remarks and drops reading errors, no flow and resolved ones', () => {
    const broken = getBrokenMeterRemarks([
      mkRemark({ id: 'a', meter_key: 'distribution_m3', status: 'damaged' }),
      mkRemark({ id: 'b', meter_key: 'intake_raw_m3', status: 'stuck' }),
      mkRemark({ id: 'c', meter_key: 'pre_mmf_m3', status: 'reading_error' }),
      mkRemark({ id: 'd', meter_key: 'post_bf_product_m3', status: 'no_flow' }),
      mkRemark({ id: 'e', meter_key: 'power_meter_kwh', status: 'damaged', resolved_at: '2026-12-10T00:00:00Z' }),
    ]);
    assert.deepEqual([...broken.keys()].sort(), ['distribution_m3', 'intake_raw_m3']);
  });
});
