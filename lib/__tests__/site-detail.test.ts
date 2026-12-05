import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeSiteParam,
  extractSitePhotos,
  matchesSiteName,
  siteHref,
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
});
