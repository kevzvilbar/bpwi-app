import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOpenJoByMeterMap,
  buildPaviaMeterJoDefaults,
  extractMeterKeyFromJobOrder,
  formatMeterJoStatusLabel,
  formatMeterJoTag,
} from '../pavia-meter-jo.ts';
import type { JobOrderRow } from '../activity-types.ts';
import type { PaviaMeterRemarkRow } from '../pavia-meter-remarks.ts';

function makeJo(over: Partial<JobOrderRow> = {}): JobOrderRow {
  return {
    id: 'jo-1',
    organization_id: 'org-1',
    jo_number: 'JO-202612-001',
    title: 'Meter Repair',
    activity_type: 'plant_meter_repair',
    priority: 'high',
    area_code_id: 'area-pl',
    site_or_well: 'Pavia Plant',
    block_lot: null,
    account_number: null,
    account_name: null,
    contact_number: null,
    description: 'Waiting for parts\n[Meter: distribution_m3]',
    assigned_operator_ids: [],
    status: 'pending',
    deadline: null,
    estimated_hours: 24,
    completed_at: null,
    tat_justification: null,
    source_activity_id: null,
    created_by: 'u-admin',
    is_sample: false,
    sample_expires_at: null,
    created_at: '2026-12-14T08:00:00Z',
    updated_at: '2026-12-14T08:00:00Z',
    ...over,
  };
}

describe('pavia-meter-jo helpers', () => {
  it('formats and extracts [Meter: <key>] tags', () => {
    const tag = formatMeterJoTag('intake_m3');
    assert.equal(tag, '[Meter: intake_m3]');
    assert.equal(extractMeterKeyFromJobOrder({ description: `Need replacement\n${tag}` }), 'intake_m3');
    assert.equal(extractMeterKeyFromJobOrder({ description: 'No tag here' }), null);
    assert.equal(extractMeterKeyFromJobOrder({ description: null }), null);
  });

  it('indexes only open non-sample plant_meter_repair job orders per meter', () => {
    const list = [
      makeJo({ id: 'closed', status: 'completed', description: '[Meter: intake_m3]' }),
      makeJo({ id: 'sample', is_sample: true, description: '[Meter: intake_m3]' }),
      makeJo({ id: 'other-act', activity_type: 'equipment_repair', description: '[Meter: intake_m3]' }),
      makeJo({ id: 'newest', jo_number: 'JO-NEW', status: 'submitted', description: '[Meter: distribution_m3]' }),
      makeJo({ id: 'older', jo_number: 'JO-OLD', status: 'pending', description: '[Meter: distribution_m3]' }),
    ];
    const map = buildOpenJoByMeterMap(list);
    assert.equal(map.has('intake_m3'), false);
    assert.equal(map.get('distribution_m3')?.jo_number, 'JO-NEW');
    assert.equal(formatMeterJoStatusLabel('submitted'), 'For Verification');
  });

  it('builds damaged and stuck defaults with PL area and meter tag', () => {
    const damaged: PaviaMeterRemarkRow = {
      id: 'rem-1',
      organization_id: 'org-1',
      meter_key: 'distribution_m3',
      remark_date: '2026-12-03',
      status: 'damaged',
      note: 'Waiting for meter replacement request',
      confirmed_by: 'u-mgr',
      confirmed_at: '2026-12-03T01:00:00Z',
      resolved_at: null,
      resolved_on: null,
      resolved_by: null,
      resolved_via: null,
      resolution_note: null,
      resolved_activity_id: null,
      resolved_reading_id: null,
      created_at: '2026-12-03T01:00:00Z',
      updated_at: '2026-12-03T01:00:00Z',
    };
    const d1 = buildPaviaMeterJoDefaults(damaged, null, [{ id: 'area-pl', code: 'PL' }]);
    assert.equal(d1.priority, 'high');
    assert.equal(d1.areaCodeId, 'area-pl');
    assert.equal(d1.siteOrWell, 'Pavia Plant');
    assert.match(d1.title, /^Meter Repair: .* \(Damaged\)$/);
    assert.equal(d1.description, 'Waiting for meter replacement request\n[Meter: distribution_m3]');

    const d2 = buildPaviaMeterJoDefaults({ ...damaged, status: 'stuck', note: null }, null, []);
    assert.equal(d2.priority, 'medium');
    assert.equal(d2.areaCodeId, null);
    assert.equal(d2.description, '[Meter: distribution_m3]');
  });
});
