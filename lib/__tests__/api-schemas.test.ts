import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAccomplishmentNudgeBody,
  parseImportQueryOptions,
  parseLeaveExportQuery,
  parsePhotoProxyQuery,
  parsePmExportQuery,
} from '../api-schemas.ts';

describe('parsePhotoProxyQuery', () => {
  const validPath = '11111111-1111-4111-8111-111111111111/2026-12-11/photo_1.webp';

  it('accepts valid org-scoped storage paths and trims surrounding whitespace', () => {
    const res = parsePhotoProxyQuery(new URLSearchParams({ path: `  ${validPath}  ` }));
    assert.deepEqual(res, { ok: true, path: validPath });
  });

  it('rejects missing, empty, traversal, and over-length paths', () => {
    for (const bad of [
      '',
      '../secret.png',
      '11111111-1111-4111-8111-111111111111/../other/photo.webp',
      'not-a-uuid/2026-12-11/photo.webp',
      `${validPath}${'a'.repeat(500)}`,
    ]) {
      const res = parsePhotoProxyQuery(new URLSearchParams({ path: bad }));
      assert.equal(res.ok, false, `Expected "${bad.slice(0, 40)}" to fail`);
    }
    assert.equal(parsePhotoProxyQuery(new URLSearchParams()).ok, false);
  });
});

describe('parsePmExportQuery', () => {
  it('fills default year bounds when omitted and sanitizes filename labels', () => {
    const res = parsePmExportQuery(new URLSearchParams(), '2026');
    assert.deepEqual(res, {
      ok: true,
      data: {
        from: '2026-01-01',
        to: '2026-12-31',
        typeFilter: '',
        statusFilter: null,
        areaFilter: '',
        safeLabel: '2026-01-01_to_2026-12-31',
      },
    });
  });

  it('accepts valid filters and strips header-unsafe characters from label', () => {
    const sp = new URLSearchParams({
      from: '2026-03-01',
      to: '2026-03-31',
      type: 'FLUSH',
      status: 'done',
      area: 'Pavia Plant',
      label: 'March 2026\r\n"evil";',
    });
    const res = parsePmExportQuery(sp, '2026');
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.data.from, '2026-03-01');
      assert.equal(res.data.to, '2026-03-31');
      assert.equal(res.data.typeFilter, 'FLUSH');
      assert.equal(res.data.statusFilter, 'done');
      assert.equal(res.data.areaFilter, 'Pavia Plant');
      assert.match(res.data.safeLabel, /^[a-zA-Z0-9_-]+$/);
    }
  });

  it('rejects reversed date ranges, invalid calendar dates, unknown statuses, and over-length params', () => {
    const reversed = parsePmExportQuery(new URLSearchParams({ from: '2026-05-01', to: '2026-04-01' }), '2026');
    assert.equal(reversed.ok, false);

    const fakeDate = parsePmExportQuery(new URLSearchParams({ from: '2026-02-30' }), '2026');
    assert.equal(fakeDate.ok, false);

    const badStatus = parsePmExportQuery(new URLSearchParams({ status: 'archived' }), '2026');
    assert.equal(badStatus.ok, false);

    const longArea = parsePmExportQuery(new URLSearchParams({ area: 'x'.repeat(200) }), '2026');
    assert.equal(longArea.ok, false);
  });
});

describe('parseLeaveExportQuery', () => {
  it('defaults to the supplied Manila year when omitted or blank', () => {
    assert.deepEqual(parseLeaveExportQuery(new URLSearchParams(), 2026), { ok: true, year: 2026 });
    assert.deepEqual(parseLeaveExportQuery(new URLSearchParams({ y: '  ' }), 2026), { ok: true, year: 2026 });
  });

  it('accepts valid 4-digit years within bounds and rejects invalid values', () => {
    assert.deepEqual(parseLeaveExportQuery(new URLSearchParams({ y: '2025' }), 2026), { ok: true, year: 2025 });
    for (const bad of ['abc', '26', '1999', '2101', '2026-01', '2026;drop']) {
      const res = parseLeaveExportQuery(new URLSearchParams({ y: bad }), 2026);
      assert.equal(res.ok, false, `Expected y=${bad} to be rejected`);
    }
  });
});

describe('parseAccomplishmentNudgeBody', () => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const shiftId = '22222222-2222-4222-8222-222222222222';

  it('accepts valid payloads and normalizes blank optional fields to null', () => {
    const res = parseAccomplishmentNudgeBody({
      targetUserId: uid,
      reportDate: '2026-12-13',
      shiftTypeId: shiftId,
      note: '  Please submit before 6 PM  ',
    });
    assert.deepEqual(res, {
      ok: true,
      data: {
        targetUserId: uid,
        reportDate: '2026-12-13',
        shiftTypeId: shiftId,
        note: 'Please submit before 6 PM',
      },
    });

    const minimal = parseAccomplishmentNudgeBody({
      targetUserId: uid,
      reportDate: '2026-12-13',
      note: '   ',
    });
    assert.deepEqual(minimal, {
      ok: true,
      data: {
        targetUserId: uid,
        reportDate: '2026-12-13',
        shiftTypeId: null,
        note: null,
      },
    });
  });

  it('rejects invalid UUIDs, fake calendar dates, and over-length notes', () => {
    assert.equal(parseAccomplishmentNudgeBody({ targetUserId: 'not-a-uuid', reportDate: '2026-12-13' }).ok, false);
    assert.equal(parseAccomplishmentNudgeBody({ targetUserId: uid, reportDate: '2026-02-30' }).ok, false);
    assert.equal(parseAccomplishmentNudgeBody({ targetUserId: uid, reportDate: '2026-12-13', shiftTypeId: 'bad' }).ok, false);
    assert.equal(parseAccomplishmentNudgeBody({ targetUserId: uid, reportDate: '2026-12-13', note: 'x'.repeat(241) }).ok, false);
  });
});

describe('parseImportQueryOptions', () => {
  it('parses dryRun and overwrite boolean flags strictly', () => {
    assert.deepEqual(parseImportQueryOptions(new URLSearchParams()), { dryRun: false, overwrite: false });
    assert.deepEqual(parseImportQueryOptions(new URLSearchParams({ dryRun: 'true', overwrite: 'true' })), {
      dryRun: true,
      overwrite: true,
    });
    assert.deepEqual(parseImportQueryOptions(new URLSearchParams({ dryRun: '1', overwrite: 'TRUE' })), {
      dryRun: false,
      overwrite: false,
    });
  });
});
