import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  STATION_QUICK_ACTIVITIES,
  defaultSiteTypeForActivity,
  filterLocationsForActivity,
  formatSiteTypeBadge,
  getActivityLocationScopeLabel,
  getSubUnitQuickSitesForArea,
  isWakeboardPlantSite,
  matchAccountServiceArea,
  resolveSiteMetadata,
  WAKEBOARD_FILTER_UNITS,
} from '../site-topology.ts';
import type { PmLocationOption } from '../pm-locations.ts';

const SAMPLE_CATALOG: PmLocationOption[] = [
  { name: 'Pavia Plant', source: 'pm_locations', area_code: 'PLANT', site_type: 'plant', tank_type: 'none', is_active: true },
  { name: 'Wakeboard Plant', source: 'pm_locations', area_code: 'PLANT', site_type: 'plant', tank_type: 'none', is_active: true },
  { name: 'Wakeboard Well 1', source: 'pm_locations', area_code: 'PLANT', site_type: 'well', tank_type: 'none', inventory_site_name: 'Wakeboard Plant', is_active: true },
  { name: 'Wakeboard Well 2', source: 'pm_locations', area_code: 'PLANT', site_type: 'well', tank_type: 'none', inventory_site_name: 'Wakeboard Plant', is_active: true },
  { name: 'Wakeboard Channel', source: 'pm_locations', area_code: 'PLANT', site_type: 'sedimentation', tank_type: 'sedimentation', inventory_site_name: 'Wakeboard Plant', is_active: true },
  { name: 'BAR Well 1', source: 'pm_locations', area_code: 'BAR', site_type: 'well', tank_type: 'ewt', is_active: true },
  { name: 'BAR Phase 1', source: 'pm_locations', area_code: 'BAR', site_type: 'zone', tank_type: 'none', is_active: true },
  { name: 'PRR Well 1', source: 'pm_locations', area_code: 'PRR', site_type: 'well', tank_type: 'ground', is_active: true },
  { name: 'PRR Village 2', source: 'pm_locations', area_code: 'PRR', site_type: 'zone', tank_type: 'none', is_active: true },
  { name: 'DHP Tank 1', source: 'pm_locations', area_code: 'DHP', site_type: 'tank', tank_type: 'ground', is_active: true },
  { name: 'DHP Court', source: 'pm_locations', area_code: 'DHP', site_type: 'yard', tank_type: 'ground', is_active: true },
  { name: 'DHP Bulk Meter', source: 'pm_locations', area_code: 'DHP', site_type: 'bulk_meter', tank_type: 'none', is_active: true },
  { name: 'LEG Bulk Water Supply', source: 'pm_locations', area_code: 'LEG', site_type: 'bulk_meter', tank_type: 'none', is_active: true },
  { name: 'LEG Tank 1', source: 'pm_locations', area_code: 'LEG', site_type: 'tank', tank_type: 'ewt', is_active: true },
  { name: 'LEG Site 3', source: 'pm_locations', area_code: 'LEG', site_type: 'zone', tank_type: 'none', is_active: true },
  { name: 'LEG Well 2', source: 'pm_locations', area_code: 'LEG', site_type: 'well', tank_type: 'none', is_active: false },
];

describe('BPWI service areas & site topology helpers', () => {
  it('matches only the first 3 characters of customer account numbers regardless of inconsistent phase/site digits', () => {
    assert.equal(matchAccountServiceArea('BARSO2003004')?.code, 'BAR');
    assert.equal(matchAccountServiceArea('PRR003001002')?.code, 'PRR');
    assert.equal(matchAccountServiceArea('PR2001002003')?.code, 'PR2');
    assert.equal(matchAccountServiceArea('DHP001002003')?.code, 'DHP');
    assert.equal(matchAccountServiceArea('LEG0S2001002')?.code, 'LEG');
    assert.equal(matchAccountServiceArea('XYZ001002003'), null);
  });

  it('provides 4 Zeomedia filters for Wakeboard Plant and identifies Wakeboard sites cleanly', () => {
    assert.equal(isWakeboardPlantSite('  wakeboard   plant '), true);
    assert.equal(isWakeboardPlantSite('Pavia Plant'), false);
    assert.deepEqual(WAKEBOARD_FILTER_UNITS, [
      'Zeomedia Filter 1',
      'Zeomedia Filter 2',
      'Zeomedia Filter 3',
      'Zeomedia Filter 4',
    ]);
  });

  it('aligns candidate sites strictly to each activity and hides inactive LEG Well 2 by default', () => {
    const names = (act: string, opts?: Parameters<typeof filterLocationsForActivity>[2]) =>
      filterLocationsForActivity(SAMPLE_CATALOG, act, opts).map((x) => x.name);

    // Bag filter: Pavia + non-Wakeboard wells only (Wakeboard has 4 Zeomedia filters, not bag filters)
    const bagSites = names('bag_filter_replacement');
    assert.ok(bagSites.includes('Pavia Plant'));
    assert.ok(bagSites.includes('BAR Well 1'));
    assert.ok(bagSites.includes('PRR Well 1'));
    assert.equal(bagSites.includes('Wakeboard Plant'), false);
    assert.equal(bagSites.includes('Wakeboard Well 1'), false);

    // Well pull-out: includes Wakeboard Well 1/2, hides inactive LEG Well 2 unless includeInactive
    const pullOut = names('well_pull_out');
    assert.ok(pullOut.includes('Wakeboard Well 1'));
    assert.ok(pullOut.includes('Wakeboard Well 2'));
    assert.equal(pullOut.includes('LEG Well 2'), false);
    assert.ok(names('well_pull_out', { includeInactive: true }).includes('LEG Well 2'));

    // Chlorine refill: Wakeboard consolidated under Wakeboard Plant (excludes Wakeboard Well 1/2)
    const clSites = names('chlorine_refill');
    assert.ok(clSites.includes('Wakeboard Plant'));
    assert.equal(clSites.includes('Wakeboard Well 1'), false);

    // Tank cleaning: includes EWT/Ground wells, tanks, Wakeboard Channel, and DHP Court (ground tank inside yard)
    const tankClean = names('tank_cleaning');
    assert.ok(tankClean.includes('Wakeboard Channel'));
    assert.ok(tankClean.includes('DHP Court'));
    assert.ok(tankClean.includes('DHP Tank 1'));
    assert.ok(tankClean.includes('LEG Tank 1'));

    // Customer metering: subdivision zones only, optionally narrowed by 3-char account area
    assert.deepEqual(names('meter_inst', { areaCodeFilter: 'PRR' }), ['PRR Village 2']);
    assert.deepEqual(names('meter_inst', { areaCodeFilter: 'LEG' }), ['LEG Site 3']);

    // Flushing: Phases, Villages, Sites & active Wells (no tanks, Wakeboard Channel, plants, yards, or bulk meters)
    const flushSites = names('flushing');
    assert.ok(flushSites.includes('BAR Phase 1'));
    assert.ok(flushSites.includes('PRR Village 2'));
    assert.ok(flushSites.includes('LEG Site 3'));
    assert.ok(flushSites.includes('BAR Well 1'));
    assert.ok(flushSites.includes('PRR Well 1'));
    assert.ok(flushSites.includes('Wakeboard Well 1'));
    assert.ok(flushSites.includes('Wakeboard Well 2'));
    assert.equal(flushSites.includes('LEG Tank 1'), false);
    assert.equal(flushSites.includes('DHP Tank 1'), false);
    assert.equal(flushSites.includes('Wakeboard Channel'), false);
    assert.equal(flushSites.includes('Pavia Plant'), false);
    assert.equal(flushSites.includes('Wakeboard Plant'), false);
    assert.equal(flushSites.includes('DHP Court'), false);
    assert.equal(flushSites.includes('DHP Bulk Meter'), false);
    assert.equal(flushSites.includes('LEG Bulk Water Supply'), false);
    assert.equal(flushSites.includes('LEG Well 2'), false);

    // Well pull-out: active wells ONLY (no tanks, zones, Wakeboard Channel, or plants)
    assert.equal(pullOut.includes('LEG Tank 1'), false);
    assert.equal(pullOut.includes('BAR Phase 1'), false);
    assert.equal(pullOut.includes('Wakeboard Channel'), false);
    assert.equal(pullOut.includes('Pavia Plant'), false);

    // Fail-closed: if no sites match an activity, return [] rather than exposing mismatched tanks
    const tanksOnly: PmLocationOption[] = [
      { name: 'LEG Tank 1', source: 'pm_locations', area_code: 'LEG', site_type: 'tank', tank_type: 'ewt', is_active: true },
    ];
    assert.deepEqual(filterLocationsForActivity(tanksOnly, 'well_pull_out'), []);
    assert.deepEqual(filterLocationsForActivity(tanksOnly, 'flushing'), []);
  });

  it('provides concise UI scope labels, site type badges, default site types, and station quick activities', () => {
    assert.equal(defaultSiteTypeForActivity('well_pull_out'), 'well');
    assert.equal(defaultSiteTypeForActivity('flushing'), 'zone');
    assert.equal(defaultSiteTypeForActivity('tank_cleaning'), 'tank');
    assert.equal(defaultSiteTypeForActivity('backwash'), 'plant');
    assert.ok(STATION_QUICK_ACTIVITIES.PL.includes('chemical_dosing'));
    assert.ok(STATION_QUICK_ACTIVITIES.FD.includes('flushing'));
    assert.ok(STATION_QUICK_ACTIVITIES.WD.includes('backwash'));
    assert.equal(getActivityLocationScopeLabel('well_pull_out'), 'Wells only');
    assert.equal(getActivityLocationScopeLabel('flushing'), 'Phases, Villages, Sites & Wells');
    assert.equal(getActivityLocationScopeLabel('tank_cleaning'), 'Tanks & Sedimentation');
    assert.equal(getActivityLocationScopeLabel(''), null);

    assert.equal(formatSiteTypeBadge(SAMPLE_CATALOG[0]), 'Plant');
    assert.equal(formatSiteTypeBadge(SAMPLE_CATALOG[5]), 'Well · EWT');
    assert.equal(formatSiteTypeBadge(SAMPLE_CATALOG[7]), 'Well · Ground Tank');
    assert.equal(formatSiteTypeBadge(SAMPLE_CATALOG[4]), 'Sedimentation');
    assert.equal(formatSiteTypeBadge(SAMPLE_CATALOG[8]), 'Village');
    assert.equal(formatSiteTypeBadge(SAMPLE_CATALOG[13]), 'EWT Tank');
    assert.equal(formatSiteTypeBadge(SAMPLE_CATALOG[14]), 'Site');
    assert.equal(formatSiteTypeBadge({ name: 'BAR Well 1 Pumphouse', site_type: 'pumphouse' }), 'Pumphouse');
    assert.equal(formatSiteTypeBadge({ name: 'PRR Well 1 Water Tank', site_type: 'tank', tank_type: 'water_tank' }), 'Water Tank');
  });

  it('normalizes legacy PLANT area_code to null and marks inactive PRR/DHP/LEG sites by default', () => {
    const plantMeta = resolveSiteMetadata({ name: 'Pavia Plant', area_code: 'PLANT', site_type: 'plant' });
    assert.equal(plantMeta.areaCode, null);
    assert.equal(plantMeta.networkGroup, 'bar_pr2_prr_dhp');
    assert.equal(plantMeta.siteType, 'plant');

    const prrInactive = resolveSiteMetadata({ name: 'PRR Wells 2–4 Pumphouse' });
    assert.equal(prrInactive.areaCode, 'PRR');
    assert.equal(prrInactive.siteType, 'pumphouse');
    assert.equal(prrInactive.isActive, false);
  });

  it('infers metadata cleanly on legacy well names and computes quick sub-units per service area', () => {
    const legacy = resolveSiteMetadata({ name: 'Well 1 BAR' });
    assert.equal(legacy.areaCode, 'BAR');
    assert.equal(legacy.siteType, 'well');
    assert.equal(legacy.tankType, 'ewt');

    assert.deepEqual(getSubUnitQuickSitesForArea('PRR', SAMPLE_CATALOG), [
      'PRR Village 1',
      'PRR Village 2',
      'PRR Village 3',
      'PRR Village 4',
    ]);
  });
});
