import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canAssignGensetToLocation,
  findActiveGensetAtLocation,
  findActiveGensetsAtFacilityRoot,
  formatGensetTag,
  isGensetHostableLocation,
  resolveGensetFacilityRoot,
  resolveTaskAssetForLocations,
  type GensetHostLocation,
  type GensetRow,
} from '../gensets.ts';

const SAMPLE_GENSETS: GensetRow[] = [
  {
    id: 'g1',
    control_no: 'GS-01',
    brand_model: 'Cummins C110D5',
    kva_rating: '100 kVA',
    fuel_type: 'Diesel',
    status: 'active',
    current_location: 'Well 1 BAR',
    notes: null,
  },
  {
    id: 'g2',
    control_no: 'GS-04',
    brand_model: 'Perkins 60kVA',
    kva_rating: '60 kVA',
    fuel_type: 'Diesel',
    status: 'active',
    current_location: 'Well 4 BAR',
    notes: null,
  },
  {
    id: 'g3',
    control_no: 'GS-09',
    brand_model: 'Backup Unit',
    kva_rating: null,
    fuel_type: 'Diesel',
    status: 'standby_yard',
    current_location: 'Well 4 BAR',
    notes: 'Pulled for service',
  },
];

describe('gensets helpers', () => {
  it('finds only active gensets by normalized location name', () => {
    assert.equal(findActiveGensetAtLocation(SAMPLE_GENSETS, '  well 4 bar ')?.control_no, 'GS-04');
    assert.equal(findActiveGensetAtLocation(SAMPLE_GENSETS, 'Well 6 PR2'), null);
    assert.equal(findActiveGensetAtLocation(SAMPLE_GENSETS, 'Well 4 BAR', 'g2'), null);
  });

  it('blocks assigning an active genset onto an already-occupied site', () => {
    const blocked = canAssignGensetToLocation(SAMPLE_GENSETS, 'well 1 bar', 'active', 'g2');
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.occupiedBy?.control_no, 'GS-01');
      assert.match(blocked.error, /already has active genset GS-01/);
    }

    assert.equal(canAssignGensetToLocation(SAMPLE_GENSETS, 'Well 6 PR2', 'active', 'g2').ok, true);
    assert.equal(canAssignGensetToLocation(SAMPLE_GENSETS, 'Well 1 BAR', 'standby_yard', 'g2').ok, true);
    assert.equal(canAssignGensetToLocation(SAMPLE_GENSETS, 'Well 1 BAR', 'active', 'g1').ok, true);
  });

  it('auto-tags GENSET PM tasks per site with Control # while respecting manual override', () => {
    assert.equal(formatGensetTag(SAMPLE_GENSETS[0]), 'GS-01 (100 kVA)');
    assert.equal(formatGensetTag(SAMPLE_GENSETS[2]), 'GS-09');

    assert.equal(
      resolveTaskAssetForLocations('GENSET', ['Well 1 BAR'], SAMPLE_GENSETS, ''),
      'GS-01 (100 kVA)',
    );
    assert.equal(
      resolveTaskAssetForLocations('GENSET', ['Well 1 BAR', 'Well 4 BAR'], SAMPLE_GENSETS, ''),
      'GS-01 (100 kVA), GS-04 (60 kVA)',
    );
    assert.equal(
      resolveTaskAssetForLocations('GENSET', ['Well 6 PR2'], SAMPLE_GENSETS, ''),
      null,
    );
    assert.equal(
      resolveTaskAssetForLocations('GENSET', ['Well 1 BAR'], SAMPLE_GENSETS, 'Custom Override'),
      'Custom Override',
    );
    assert.equal(
      resolveTaskAssetForLocations('FLUSH', ['Well 1 BAR'], SAMPLE_GENSETS, ''),
      null,
    );
  });

  it('enforces hostable site types, facility-root rollup across parent/pumphouse, and Pavia Plant capacity 2', () => {
    const catalog: GensetHostLocation[] = [
      { id: 'loc-pavia', name: 'Pavia Plant', site_type: 'plant', is_active: true, max_active_gensets: 2 },
      { id: 'loc-bar1', name: 'BAR Well 1', area_code: 'BAR', site_type: 'well', is_active: true, max_active_gensets: 1 },
      { id: 'loc-bar1-ph', name: 'BAR Well 1 Pumphouse', parent_id: 'loc-bar1', area_code: 'BAR', site_type: 'pumphouse', is_active: true, max_active_gensets: 1 },
      { id: 'loc-bar-z1', name: 'BAR Phase 1', area_code: 'BAR', site_type: 'zone', is_active: true, max_active_gensets: 0 },
      { id: 'loc-prr-w2', name: 'PRR Well 2', area_code: 'PRR', site_type: 'well', is_active: false, max_active_gensets: 1 },
    ];

    assert.equal(isGensetHostableLocation(catalog[0]), true);
    assert.equal(isGensetHostableLocation(catalog[2]), true);
    assert.equal(isGensetHostableLocation(catalog[3]), false);
    assert.equal(isGensetHostableLocation(catalog[4]), false);

    assert.equal(resolveGensetFacilityRoot('BAR Well 1 Pumphouse', catalog).rootName, 'BAR Well 1');
    assert.equal(resolveGensetFacilityRoot('Pavia Plant', catalog).maxActiveGensets, 2);

    const activeNoSite = canAssignGensetToLocation(SAMPLE_GENSETS, '', 'active', 'g2', catalog);
    assert.equal(activeNoSite.ok, false);

    const zoneBlocked = canAssignGensetToLocation(SAMPLE_GENSETS, 'BAR Phase 1', 'active', 'g2', catalog);
    assert.equal(zoneBlocked.ok, false);

    const gensetsWithBar1: GensetRow[] = [
      ...SAMPLE_GENSETS,
      { id: 'g-bar1', control_no: 'GS-10', brand_model: null, kva_rating: null, fuel_type: 'Diesel', status: 'active', current_location: 'BAR Well 1', notes: null },
      { id: 'g-pav1', control_no: 'GS-11', brand_model: null, kva_rating: null, fuel_type: 'Diesel', status: 'active', current_location: 'Pavia Plant', notes: null },
    ];

    // Sibling Pumphouse shares root BAR Well 1 -> blocked for second active genset
    const pumphouseBlocked = canAssignGensetToLocation(gensetsWithBar1, 'BAR Well 1 Pumphouse', 'active', 'g-new', catalog);
    assert.equal(pumphouseBlocked.ok, false);
    assert.equal(findActiveGensetsAtFacilityRoot(gensetsWithBar1, 'BAR Well 1 Pumphouse', catalog).length, 1);

    // Pavia Plant allows a 2nd active genset, then blocks a 3rd
    assert.equal(canAssignGensetToLocation(gensetsWithBar1, 'Pavia Plant', 'active', 'g-new', catalog).ok, true);
    const gensetsWithTwoPavia: GensetRow[] = [
      ...gensetsWithBar1,
      { id: 'g-pav2', control_no: 'GS-12', brand_model: null, kva_rating: null, fuel_type: 'Diesel', status: 'active', current_location: 'Pavia Plant', notes: null },
    ];
    assert.equal(canAssignGensetToLocation(gensetsWithTwoPavia, 'Pavia Plant', 'active', 'g-new', catalog).ok, false);
  });
});
