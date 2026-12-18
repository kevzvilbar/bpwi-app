import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSitesTabHref,
  filterManageableLocations,
  resolveSitesTab,
  type ManageableLocationLike,
} from '../sites-tabs.ts';

test('resolveSitesTab restricts non-managers to directory regardless of query param', () => {
  assert.equal(resolveSitesTab('locations', false, false), 'directory');
  assert.equal(resolveSitesTab('gensets', false, false), 'directory');
  assert.equal(resolveSitesTab('sites', false, false), 'directory');
  assert.equal(resolveSitesTab(undefined, false, false), 'directory');
});

test('resolveSitesTab resolves valid management tabs for authorized roles', () => {
  assert.equal(resolveSitesTab('gensets', true, false), 'directory');
  assert.equal(resolveSitesTab('locations', false, true), 'directory');
  assert.equal(resolveSitesTab('gensets', false, true), 'gensets');
  assert.equal(resolveSitesTab('locations', true, true), 'locations');
  assert.equal(resolveSitesTab('sites', true, true), 'locations');
  assert.equal(resolveSitesTab('GEN', true, true), 'directory');
  assert.equal(resolveSitesTab('gensets', true, true), 'gensets');
  assert.equal(resolveSitesTab(['locations', 'gensets'], true, true), 'locations');
  assert.equal(resolveSitesTab('', true, true), 'directory');
  assert.equal(resolveSitesTab(null, true, true), 'directory');
});

test('buildSitesTabHref produces clean canonical URLs', () => {
  assert.equal(buildSitesTabHref('directory'), '/sites');
  assert.equal(buildSitesTabHref('locations'), '/sites?tab=locations');
  assert.equal(buildSitesTabHref('gensets'), '/sites?tab=gensets');
});

test('filterManageableLocations filters by status and matches name, area, type, and parent name', () => {
  const rows: ManageableLocationLike[] = [
    { id: 'p1', name: 'Pavia Plant', site_type: 'plant', is_active: true },
    { id: 'c1', name: 'Floc Tank 1', parent_id: 'p1', site_type: 'sedimentation', is_active: true },
    { id: 'w1', name: 'BAR Well 1', area_code: 'BAR', site_type: 'well', is_active: true },
    { id: 'w2', name: 'PRR Well 2', area_code: 'PRR', site_type: 'well', is_active: false },
  ];

  assert.equal(filterManageableLocations(rows, '', 'all').length, 4);
  assert.equal(filterManageableLocations(rows, '', 'active').length, 3);
  assert.deepEqual(
    filterManageableLocations(rows, '', 'inactive').map((r) => r.id),
    ['w2'],
  );

  // Matches parent facility name
  assert.deepEqual(
    filterManageableLocations(rows, 'pavia', 'all').map((r) => r.id),
    ['p1', 'c1'],
  );

  // Matches area code
  assert.deepEqual(
    filterManageableLocations(rows, 'bar', 'active').map((r) => r.id),
    ['w1'],
  );

  // Matches site_type
  assert.deepEqual(
    filterManageableLocations(rows, 'sedimentation', 'all').map((r) => r.id),
    ['c1'],
  );
});
