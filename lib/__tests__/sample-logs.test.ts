import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { canEditLogRow, canVerifyActivityRow, describeSampleCleanupHealth, excludeSamples, formatSampleRemaining, isActiveSample } from '../sample-logs.ts';
import { isSamplePhotoPath, isStoragePathOwnedByOrg, isValidActivityStoragePath, samplePhotoStem } from '../activity-media.ts';

describe('sample-logs helpers', () => {
  it('checks sample activity and formats remaining 24h window', () => {
    const now = Date.UTC(2026, 10, 24, 12, 0, 0);
    const in5h = new Date(now + (5 * 60 + 15) * 60_000).toISOString();
    const in40m = new Date(now + 40 * 60_000).toISOString();
    const expired = new Date(now - 60_000).toISOString();

    assert.equal(isActiveSample({ is_sample: false }, now), false);
    assert.equal(isActiveSample({ is_sample: true, sample_expires_at: in5h }, now), true);
    assert.equal(isActiveSample({ is_sample: true, sample_expires_at: expired }, now), false);

    assert.equal(formatSampleRemaining(in5h, now), '5h 15m left');
    assert.equal(formatSampleRemaining(in40m, now), '40m left');
    assert.equal(formatSampleRemaining(expired, now), 'Expired');
  });

  it('filters sample rows out via excludeSamples', () => {
    const rows = [
      { id: '1', is_sample: false },
      { id: '2', is_sample: true },
      { id: '3' },
    ];
    assert.deepEqual(
      excludeSamples(rows).map((r) => r.id),
      ['1', '3'],
    );
  });

  it('excludes sample rows in every KPI, badge, and report aggregate query', () => {
    const kpiSrc = fs.readFileSync(path.resolve(process.cwd(), 'components/kpi/useActivitiesKpiData.ts'), 'utf8');
    assert.match(kpiSrc, /fetchKpiDashboardData/);
    const reportingApiSrc = fs.readFileSync(path.resolve(process.cwd(), 'lib/reporting-queries-api.ts'), 'utf8');
    const kpiFnMatch = reportingApiSrc.match(
      /export async function fetchKpiDashboardData[\s\S]*?(?=\nexport async function )/,
    );
    assert.ok(kpiFnMatch, 'fetchKpiDashboardData must exist in lib/reporting-queries-api.ts');
    const isSampleFilterCount = (kpiFnMatch[0].match(/\.eq\('is_sample',\s*false\)/g) ?? []).length;
    assert.equal(
      isSampleFilterCount,
      4,
      'fetchKpiDashboardData must filter is_sample=false on acts, gensetActs, jobOrders, and accomplishment_reports queries',
    );

    const waterLossSrc = fs.readFileSync(path.resolve(process.cwd(), 'components/ActivitiesWaterLossTab.tsx'), 'utf8');
    assert.match(waterLossSrc, /fetchWaterLossActivities/);
    const activityOpsApiSrc = fs.readFileSync(path.resolve(process.cwd(), 'lib/activity-ops-api.ts'), 'utf8');
    assert.match(
      activityOpsApiSrc,
      /export async function fetchWaterLossActivities[\s\S]*?from\('daily_activities'\)[\s\S]*?\.eq\('is_sample',\s*false\)/,
    );

    const paviaTabSrc = fs.readFileSync(path.resolve(process.cwd(), 'components/ActivitiesPaviaPlantTab.tsx'), 'utf8');
    assert.match(paviaTabSrc, /fetchPaviaPlantTabData/);
    const paviaApiSrc = fs.readFileSync(path.resolve(process.cwd(), 'lib/pavia-plant-api.ts'), 'utf8');
    assert.match(paviaApiSrc, /from\('daily_activities'\)[\s\S]*?\.eq\('is_sample',\s*false\)/);

    const profileSrc = fs.readFileSync(path.resolve(process.cwd(), 'lib/profile.ts'), 'utf8');
    assert.match(profileSrc, /from\('accomplishment_reports'\)[\s\S]*?\.eq\('is_sample',\s*false\)/);

    const reportsPageSrc = fs.readFileSync(path.resolve(process.cwd(), 'app/reports/page.tsx'), 'utf8');
    assert.match(reportsPageSrc, /from\('daily_activities'\)[\s\S]*?\.eq\('is_sample',\s*false\)/);

    const reportsApiSrc = fs.readFileSync(path.resolve(process.cwd(), 'components/reports/accomplishment-api.ts'), 'utf8');
    const repSampleCount = (reportsApiSrc.match(/\.eq\('is_sample',\s*false\)/g) ?? []).length;
    // Both "pull activities" paths share fetchScopedSourcesForWindow, so there is a single query to filter.
    assert.equal(repSampleCount, 1, 'AccomplishmentReports API must filter is_sample=false when loading activities');
    assert.match(
      reportsApiSrc,
      /async function fetchScopedSourcesForWindow[\s\S]*?\.from\('daily_activities'\)[\s\S]*?\.eq\('is_sample',\s*false\)/,
      'the shared window query must be the one carrying the is_sample filter',
    );

    const empGenSrc = fs.readFileSync(path.resolve(process.cwd(), 'components/EmployeeAccomplishmentGenerator.tsx'), 'utf8');
    assert.match(empGenSrc, /fetchEmployeeAccomplishmentSources/);
    const empFnMatch = reportingApiSrc.match(
      /export async function fetchEmployeeAccomplishmentSources[\s\S]*?(?=\nexport async function )/,
    );
    assert.ok(empFnMatch, 'fetchEmployeeAccomplishmentSources must exist in lib/reporting-queries-api.ts');
    const empGenSampleCount = (empFnMatch[0].match(/\.eq\('is_sample',\s*false\)/g) ?? []).length;
    assert.equal(empGenSampleCount, 2, 'fetchEmployeeAccomplishmentSources must filter is_sample=false on activities and saved reports');
  });

  it('queues sample photo paths before deleting expired samples, so deletion never waits for the cron route', () => {
    const sql35 = fs.readFileSync(path.resolve(process.cwd(), 'supabase/migrations/035_dept_head_sample_only_edits.sql'), 'utf8');
    const queueIdx = sql35.indexOf('insert into sample_photo_cleanup');
    const deleteIdx = sql35.indexOf('delete from daily_activities where is_sample = true');
    assert.ok(queueIdx > 0 && deleteIdx > queueIdx, 'photo paths must be queued before the sample rows are deleted');
    assert.doesNotMatch(sql35, /cardinality\(photo_storage_paths\)/, 'row deletion must not be gated on photos');

    const routeSrc = fs.readFileSync(path.resolve(process.cwd(), 'app/api/activities/purge-photos/route.ts'), 'utf8');
    assert.match(routeSrc, /executeSamplePurge[\s\S]*purge_expired_sample_records[\s\S]*drainSamplePhotoQueue/);
    assert.match(routeSrc, /sample_photo_cleanup[\s\S]*removeStoragePathsInChunks[\s\S]*failedPaths/);
  });

  it('enforces sample-only edits for managers and read-only logs for schedulers/viewers (mirrors 035/043 DB guards)', () => {
    assert.equal(canEditLogRow('manager', { is_sample: true }), true);
    assert.equal(canEditLogRow('manager', { is_sample: false }), false);
    assert.equal(canEditLogRow('manager', {}), false);
    for (const role of ['scheduler', 'viewer']) {
      assert.equal(canEditLogRow(role, { is_sample: false }), false, role);
      assert.equal(canEditLogRow(role, { is_sample: true }), false, role);
    }
    for (const role of ['admin', 'operator']) {
      assert.equal(canEditLogRow(role, { is_sample: false }), true, role);
    }
  });

  it('blocks self-verification for all users including admins via canVerifyActivityRow', () => {
    assert.equal(
      canVerifyActivityRow({ is_sample: false, status: 'submitted', logged_by: 'admin-1' }, true, 'admin-1'),
      false,
    );
    assert.equal(
      canVerifyActivityRow({ is_sample: false, status: 'submitted', logged_by: 'op-1' }, true, 'admin-1'),
      true,
    );
    assert.equal(
      canVerifyActivityRow({ is_sample: true, status: 'submitted', logged_by: 'op-1' }, true, 'admin-1'),
      false,
    );
    assert.equal(
      canVerifyActivityRow({ is_sample: false, status: 'verified', logged_by: 'op-1' }, true, 'admin-1'),
      false,
    );
    assert.equal(
      canVerifyActivityRow({ is_sample: false, status: 'submitted', logged_by: 'op-1' }, false, 'op-2'),
      false,
    );
  });

  it('allows admin to verify own proxy log only when lead_operator_id is another operator (migration 085)', () => {
    // Admin proxy-logged for op-other (admin has a different linked operatorId) -> allowed
    assert.equal(
      canVerifyActivityRow(
        { is_sample: false, status: 'submitted', logged_by: 'admin-1', lead_operator_id: 'op-other' },
        true,
        'admin-1',
        { isAdmin: true, operatorId: 'op-admin' },
      ),
      true,
    );
    // Admin proxy-logged for op-other (admin has no linked operatorId) -> allowed
    assert.equal(
      canVerifyActivityRow(
        { is_sample: false, status: 'submitted', logged_by: 'admin-1', lead_operator_id: 'op-other' },
        true,
        'admin-1',
        { isAdmin: true, operatorId: null },
      ),
      true,
    );
    // Admin own log without lead_operator_id -> blocked
    assert.equal(
      canVerifyActivityRow(
        { is_sample: false, status: 'submitted', logged_by: 'admin-1', lead_operator_id: null },
        true,
        'admin-1',
        { isAdmin: true, operatorId: 'op-admin' },
      ),
      false,
    );
    // Admin own log assigned to admin's own operatorId -> blocked
    assert.equal(
      canVerifyActivityRow(
        { is_sample: false, status: 'submitted', logged_by: 'admin-1', lead_operator_id: 'op-admin' },
        true,
        'admin-1',
        { isAdmin: true, operatorId: 'op-admin' },
      ),
      false,
    );
    // Admin sample proxy log -> blocked
    assert.equal(
      canVerifyActivityRow(
        { is_sample: true, status: 'submitted', logged_by: 'admin-1', lead_operator_id: 'op-other' },
        true,
        'admin-1',
        { isAdmin: true, operatorId: 'op-admin' },
      ),
      false,
    );
    // Non-admin (e.g. manager/scheduler) verifying own proxy log -> blocked
    assert.equal(
      canVerifyActivityRow(
        { is_sample: false, status: 'submitted', logged_by: 'mgr-1', lead_operator_id: 'op-other' },
        true,
        'mgr-1',
        { isAdmin: false, operatorId: null },
      ),
      false,
    );
  });

  it('names sample photos with the sample- prefix that the Storage policy keys on', () => {
    assert.equal(samplePhotoStem('123-abc', true), 'sample-123-abc');
    assert.equal(samplePhotoStem('123-abc', false), '123-abc');
    const org = '11111111-1111-4111-8111-111111111111';
    assert.equal(isSamplePhotoPath(`${org}/2026-11-25/sample-123-abc.webp`), true);
    assert.equal(isSamplePhotoPath(`${org}/2026-11-25/123-abc.webp`), false);
    assert.equal(isValidActivityStoragePath(`${org}/2026-11-25/sample-123-abc.webp`), true);
    assert.equal(isStoragePathOwnedByOrg(`${org}/2026-11-25/sample-123-abc.webp`, org), true);
  });

  it('warns admins only when sample cleanup is actually behind', () => {
    assert.equal(describeSampleCleanupHealth(null), null);
    assert.equal(
      describeSampleCleanupHealth({ overdue_samples: 0, queued_photos: 3, oldest_queued_hours: 5, pg_cron_scheduled: true }),
      null,
    );
    assert.match(
      describeSampleCleanupHealth({ overdue_samples: 4, queued_photos: 0, oldest_queued_hours: 0, pg_cron_scheduled: false }) ?? '',
      /pg_cron cleanup is not scheduled/,
    );
    assert.match(
      describeSampleCleanupHealth({ overdue_samples: 4, queued_photos: 0, oldest_queued_hours: 0, pg_cron_scheduled: true }) ?? '',
      /Check the hourly Supabase pg_cron job/,
    );
    assert.match(
      describeSampleCleanupHealth({ overdue_samples: 0, queued_photos: 9, oldest_queued_hours: 60, pg_cron_scheduled: true }) ?? '',
      /waiting 60h/,
    );
  });

  it('threads the sample flag through every photo upload path', () => {
    const modal = fs.readFileSync(path.resolve(process.cwd(), 'components/ActivityLoggerModal.tsx'), 'utf8');
    assert.match(modal, /useActivityLoggerForm/);
    const formHook = fs.readFileSync(path.resolve(process.cwd(), 'components/useActivityLoggerForm.ts'), 'utf8');
    assert.match(formHook, /uploadActivityPhotosBatch/);
    assert.match(formHook, /isSample:\s*Boolean\(p\.sampleOnly \|\| isSample\)/);
    const photoHandlers = fs.readFileSync(path.resolve(process.cwd(), 'components/activity-logger/photo-handlers.ts'), 'utf8');
    assert.match(photoHandlers, /uploadActivityPhoto\(sb, orgId, file, \{ sample:/);
    const sync = fs.readFileSync(path.resolve(process.cwd(), 'lib/offline-sync-core.ts'), 'utf8');
    assert.match(sync, /sample: body\.is_sample === true/);
  });

  it('enforces sample-prefix path isolation and org check in purge-photos route', () => {
    const routeSrc = fs.readFileSync(path.resolve(process.cwd(), 'app/api/activities/purge-photos/route.ts'), 'utf8');
    assert.match(routeSrc, /isSamplePhotoPath/);
    assert.match(
      routeSrc,
      /isStoragePathOwnedByOrg\(row\.storage_path,\s*row\.organization_id\)\s*&&\s*isSamplePhotoPath\(row\.storage_path\)/,
    );
    assert.match(routeSrc, /!prof\.organization_id/);
  });
});
