import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSiteDetailTabs,
  decodeSiteParam,
  extractSitePhotos,
  groupSiteDirectory,
  matchesSiteName,
  resolveSiteDetailTab,
  siteHref,
  siteTabHref,
  summarizeSiteDirectory,
} from '../site-detail.ts';

describe('site-detail helpers', () => {
  it('encodes/decodes site URLs and matches normalized names', () => {
    assert.equal(siteHref('Well 4 / BAR'), '/sites/Well%204%20%2F%20BAR');
    assert.equal(decodeSiteParam('Well%204%20%2F%20BAR'), 'Well 4 / BAR');
    assert.equal(matchesSiteName('  well   4  bar ', 'Well 4 BAR'), true);
    assert.equal(matchesSiteName('Well 1', 'Well 4 BAR'), false);
  });

  it('extracts newest non-sample, non-purged site photos and summarizes site counts', () => {
    const photos = extractSitePhotos([
      {
        id: 'a-old',
        activity_type: 'pump_monitoring',
        activity_date: '2026-12-01',
        completed_at: '2026-12-01T08:00:00Z',
        created_at: '2026-12-01T08:00:00Z',
        photo_urls: ['https://example.com/1.jpg'],
        photo_storage_paths: ['p1.jpg'],
        photos_purged_at: null,
        is_sample: false,
      },
      {
        id: 'a-new',
        activity_type: 'backwash',
        activity_date: '2026-12-05',
        completed_at: '2026-12-05T10:00:00Z',
        created_at: '2026-12-05T10:00:00Z',
        photo_urls: ['https://example.com/2.jpg'],
        photo_storage_paths: ['p2.jpg'],
        photos_purged_at: null,
        is_sample: false,
      },
      {
        id: 'a-purged',
        activity_type: 'backwash',
        activity_date: '2026-11-01',
        completed_at: '2026-11-01T10:00:00Z',
        created_at: '2026-11-01T10:00:00Z',
        photo_urls: ['https://example.com/old.jpg'],
        photo_storage_paths: [],
        photos_purged_at: '2026-12-02T00:00:00Z',
        is_sample: false,
      },
    ]);
    assert.equal(photos.length, 2);
    assert.equal(photos[0].activityId, 'a-new');

    const dir = summarizeSiteDirectory({
      today: '2026-12-05',
      catalogSites: [{ name: 'Pavia Plant', stationCode: 'PL' }, { name: 'Well 4 BAR', stationCode: 'FD' }],
      activities: [
        { site_or_well: 'Pavia Plant', activity_date: '2026-12-05', photo_urls: ['https://example.com/2.jpg'], photos_purged_at: null, is_sample: false },
      ],
      siteInventories: [
        { siteKey: 'well 4 bar', siteName: 'Well 4 BAR', balances: [], hasMovements: true, lowCount: 0, outCount: 1, discrepancyCount: 0 },
      ],
      pmTasks: [
        { locations: ['Pavia Plant'], scheduled_date: '2026-12-03', status: 'planned' },
      ],
    });
    assert.equal(dir[0].siteName, 'Well 4 BAR');
    assert.equal(dir[0].outStockCount, 1);
    assert.equal(dir[1].siteName, 'Pavia Plant');
    assert.equal(dir[1].overduePmCount, 1);
    assert.equal(dir[1].photoCount, 1);
  });

  it('nests children under parent_id, rolls up counts, and groups into Plants, Networks, Facilities & Zones', () => {
    const entries = summarizeSiteDirectory({
      today: '2026-12-06',
      catalogSites: [
        { id: 'pl-pavia', name: 'Pavia Plant', area_code: null, site_type: 'plant', network_group: 'bar_pr2_prr_dhp', sort_order: 1 },
        { id: 'pl-wb', name: 'Wakeboard Plant', area_code: null, site_type: 'plant', network_group: 'bar_pr2_prr_dhp', sort_order: 2 },
        { id: 'wb-1', name: 'Wakeboard Well 1', parent_id: 'pl-wb', area_code: null, site_type: 'well', network_group: 'bar_pr2_prr_dhp', sort_order: 3 },
        { id: 'bar-w1', name: 'BAR Well 1', area_code: 'BAR', site_type: 'well', tank_type: 'ewt', network_group: 'bar_pr2_prr_dhp', sort_order: 10 },
        { id: 'bar-w1-ph', name: 'BAR Well 1 Pumphouse', parent_id: 'bar-w1', area_code: 'BAR', site_type: 'pumphouse', network_group: 'bar_pr2_prr_dhp', sort_order: 11 },
        { id: 'bar-p1', name: 'BAR Phase 1', area_code: 'BAR', site_type: 'zone', network_group: 'bar_pr2_prr_dhp', sort_order: 26 },
        { id: 'leg-t1', name: 'LEG Tank 1', area_code: 'LEG', site_type: 'tank', tank_type: 'ewt', network_group: 'leganes', sort_order: 71 },
        { id: 'leg-s1', name: 'LEG Site 1', area_code: 'LEG', site_type: 'zone', network_group: 'leganes', sort_order: 75 },
      ],
      activities: [
        { site_or_well: 'BAR Well 1 Pumphouse', activity_date: '2026-12-06', photo_urls: ['https://example.com/ph.jpg'], is_sample: false },
      ],
      siteInventories: [],
      pmTasks: [],
    });

    const barWell1 = entries.find((e) => e.siteName === 'BAR Well 1');
    assert.ok(barWell1);
    assert.equal(barWell1.children.length, 1);
    assert.equal(barWell1.children[0].siteName, 'BAR Well 1 Pumphouse');
    assert.equal(barWell1.activityCount, 1);
    assert.equal(barWell1.photoCount, 1);

    const grouped = groupSiteDirectory(entries);
    assert.deepEqual(grouped.plants.map((p) => p.siteName), ['Pavia Plant', 'Wakeboard Plant']);
    assert.equal(grouped.plants[0].serviceAreaCode, null);
    assert.equal(grouped.networks.length, 2);
    assert.equal(grouped.networks[0].id, 'bar_pr2_prr_dhp');
    assert.equal(grouped.networks[0].areas[0].code, 'BAR');
    assert.deepEqual(grouped.networks[0].areas[0].facilities.map((f) => f.siteName), ['BAR Well 1']);
    assert.deepEqual(grouped.networks[0].areas[0].zones.map((z) => z.siteName), ['BAR Phase 1']);
    assert.equal(grouped.networks[1].id, 'leganes');
    assert.equal(grouped.networks[1].areas[0].code, 'LEG');
  });

  it('resolves the site tab from ?tab= and only offers the pump tab for VFD sites', () => {
    assert.equal(resolveSiteDetailTab('pump-frequency', true), 'pump-frequency');
    assert.equal(resolveSiteDetailTab(' Pump-Frequency ', true), 'pump-frequency');
    assert.equal(resolveSiteDetailTab('pump-frequency', false), 'overview');
    assert.equal(resolveSiteDetailTab(['stock', 'photos'], false), 'stock');
    assert.equal(resolveSiteDetailTab('nonsense', true), 'overview');
    assert.equal(resolveSiteDetailTab(undefined, true), 'overview');
  });

  it('builds tab links and labels, adding Pump frequency last when the site has VFDs', () => {
    assert.equal(siteTabHref('BAR Well 3', 'pump-frequency'), '/sites/BAR%20Well%203?tab=pump-frequency');
    assert.equal(siteTabHref('BAR Well 3', 'overview'), '/sites/BAR%20Well%203');
    const counts = { activities: 4, stock: 2, pm: 1, photos: 0 };
    assert.deepEqual(buildSiteDetailTabs(counts, false).map((t) => t.label), ['Overview', 'Activities (4)', 'Stock (2)', 'PM (1)', 'Photos (0)']);
    assert.equal(buildSiteDetailTabs(counts, true).at(-1)?.id, 'pump-frequency');
  });
});
