import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSourcePayload,
  permitteeFormFrom,
  permitteeRowFields,
  sourceFormFrom,
} from '../nwrb-setup-form.ts';
import type { NwrbSourceRow } from '../nwrb-types.ts';

const NOW = '2026-01-01T00:00:00.000Z';

describe('nwrb-setup-form', () => {
  it('builds blank defaults for a new source', () => {
    const f = sourceFormFrom(null);
    assert.equal(f.sourceKind, 'groundwater');
    assert.equal(f.permitType, 'water_permit');
    assert.equal(f.purpose, 'Domestic / Municipal');
    assert.equal(f.isTested, 'unknown');
    assert.equal(f.isActive, true);
    assert.equal(f.grantedLps, '');
  });

  it('maps a stored source into form state', () => {
    const src = {
      source_name: 'BAR Well 1', location_id: 'loc-1', source_kind: 'surfacewater', permit_type: 'conditional_water_permit',
      permit_no: '123', purpose: 'Industrial', granted_lps: 12.5, date_issued: '2025-02-03', source_location: 'Brgy X',
      nwrb_tag_no: 'T1', latitude: '10.1', longitude: '122.2', permittee_override: null, permittee_profile_id: 'p1',
      meter_brand: 'B', meter_serial_no: 'S', meter_size: '4"', is_meter_tested: false, test_result: 'ok',
      date_tested: null, testing_lab: 'Lab', pavia_meter_column: 'pre_mmf_m3', is_active: false,
    } as unknown as NwrbSourceRow;
    const f = sourceFormFrom(src);
    assert.equal(f.grantedLps, '12.5');
    assert.equal(f.isTested, 'no');
    assert.equal(f.dateTested, '');
    assert.equal(f.paviaCol, 'pre_mmf_m3');
    assert.equal(f.isActive, false);
    assert.equal(f.sourceProfileId, 'p1');
  });

  it('requires a source name and a non-negative lps', () => {
    const base = sourceFormFrom(null);
    assert.deepEqual(buildSourcePayload(base, { orgId: 'o', hasProfiles: false }), { error: 'Name of Source is required.' });
    const neg = buildSourcePayload({ ...base, sourceName: 'A', grantedLps: '-1' }, { orgId: 'o', hasProfiles: false });
    assert.equal(neg.error, 'Amount of Water Granted (lps) must be 0 or greater.');
    const nan = buildSourcePayload({ ...base, sourceName: 'A', grantedLps: 'abc' }, { orgId: 'o', hasProfiles: false });
    assert.equal(nan.error, 'Amount of Water Granted (lps) must be 0 or greater.');
  });

  it('trims, rounds and nulls empty optional fields in the payload', () => {
    const f = { ...sourceFormFrom(null), sourceName: '  BAR 1 ', grantedLps: ' 1.234567 ', permitNo: ' 9 ', isTested: 'yes' as const };
    const r = buildSourcePayload(f, { orgId: 'org', hasProfiles: false, nowIso: NOW });
    assert.equal(r.error, null);
    if (r.error !== null) return;
    assert.equal(r.sourceName, 'BAR 1');
    assert.equal(r.payload.granted_lps, 1.2346);
    assert.equal(r.payload.permit_no, '9');
    assert.equal(r.payload.date_issued, null);
    assert.equal(r.payload.location_id, null);
    assert.equal(r.payload.is_meter_tested, true);
    assert.equal(r.payload.updated_at, NOW);
    assert.equal('permittee_profile_id' in r.payload, false);
  });

  it('only sends permittee_profile_id once profiles exist or one is already set', () => {
    const f = { ...sourceFormFrom(null), sourceName: 'A' };
    const withProfiles = buildSourcePayload(f, { orgId: 'o', hasProfiles: true });
    assert.equal(withProfiles.error, null);
    if (withProfiles.error === null) assert.equal(withProfiles.payload.permittee_profile_id, null);
    const withSet = buildSourcePayload({ ...f, sourceProfileId: 'p9' }, { orgId: 'o', hasProfiles: false });
    if (withSet.error === null) assert.equal(withSet.payload.permittee_profile_id, 'p9');
  });

  it('maps permittee profiles with null-safe defaults and trims on save', () => {
    assert.equal(permitteeFormFrom(null).permName, '');
    const f = permitteeFormFrom({ profile_name: 'W', permittee_name: ' Co ', email: null, default_submitted_by_title: 'HEAD' });
    assert.equal(f.profileName, 'W');
    assert.equal(f.email, '');
    const row = permitteeRowFields(f);
    assert.equal(row.permittee_name, 'Co');
    assert.equal(row.default_submitted_by_title, 'HEAD');
  });
});
