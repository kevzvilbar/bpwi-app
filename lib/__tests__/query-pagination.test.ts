import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSiteActivityOrFilter,
  buildSiteNameIlikePattern,
  fetchAllPages,
  isOwnActivityRow,
} from '../query-pagination.ts';
import { attachPhoneNumbers, buildStaffPhoneMaps, canViewStaffPhones } from '../staff-phones.ts';

describe('query-pagination helpers', () => {
  it('fetches every page beyond the default 1,000-row cap until a partial page ends pagination', async () => {
    const totalRows = 2350;
    const all = Array.from({ length: totalRows }, (_, i) => ({ id: i + 1 }));
    const seenRanges: Array<[number, number]> = [];

    const res = await fetchAllPages(
      async (from, to) => {
        seenRanges.push([from, to]);
        return { data: all.slice(from, to + 1), error: null };
      },
      { pageSize: 1000, maxPages: 10 },
    );

    assert.equal(res.error, null);
    assert.equal(res.truncated, false);
    assert.equal(res.data.length, totalRows);
    assert.equal(res.data[0].id, 1);
    assert.equal(res.data[totalRows - 1].id, totalRows);
    assert.deepEqual(seenRanges, [
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it('handles exact page-size boundaries and stops cleanly on empty trailing page', async () => {
    const all = Array.from({ length: 1000 }, (_, i) => ({ id: i }));
    const res = await fetchAllPages(
      async (from, to) => ({ data: all.slice(from, to + 1), error: null }),
      { pageSize: 500, maxPages: 10 },
    );
    assert.equal(res.data.length, 1000);
    assert.equal(res.truncated, false);
    assert.equal(res.error, null);
  });

  it('marks truncated when hitting maxPages and stops immediately on query error', async () => {
    const trunc = await fetchAllPages(
      async (from, to) => ({
        data: Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i })),
        error: null,
      }),
      { pageSize: 100, maxPages: 3 },
    );
    assert.equal(trunc.data.length, 300);
    assert.equal(trunc.truncated, true);

    const errored = await fetchAllPages(
      async (from, to) => {
        if (from === 100) return { data: null, error: { message: 'boom' } };
        return { data: Array.from({ length: to - from + 1 }, (_, i) => ({ id: from + i })), error: null };
      },
      { pageSize: 100, maxPages: 5 },
    );
    assert.equal(errored.data.length, 100);
    assert.equal(errored.error?.message, 'boom');
  });

  it('builds safe PostgREST site filters for site_or_well and area_code_id', () => {
    assert.equal(buildSiteNameIlikePattern('Well 4 (BAR)'), 'Well%4%(BAR)');
    assert.equal(buildSiteNameIlikePattern('100%_test'), '100\\%\\_test');

    const areaUuid = '11111111-1111-4111-8111-111111111111';
    const filter = buildSiteActivityOrFilter(['Pavia Plant', 'Pavia Clarifier 1'], [areaUuid, 'not-a-uuid']);
    assert.ok(filter);
    assert.match(filter, new RegExp(`area_code_id\\.in\\.\\(${areaUuid}\\)`));
    assert.doesNotMatch(filter, /not-a-uuid/);
    assert.match(filter, /site_or_well\.ilike\."Pavia%Plant"/);
    assert.match(filter, /site_or_well\.ilike\."Pavia%Clarifier%1"/);
    assert.equal(buildSiteActivityOrFilter([], []), null);
  });

  it('scopes non-supervisor site activity rows to own logged_by, lead, or crew membership', () => {
    assert.equal(isOwnActivityRow({ logged_by: 'u-1', lead_operator_id: null, crew_operator_ids: [] }, 'u-1', null), true);
    assert.equal(isOwnActivityRow({ logged_by: 'u-2', lead_operator_id: 'op-1', crew_operator_ids: [] }, 'u-1', 'op-1'), true);
    assert.equal(isOwnActivityRow({ logged_by: 'u-2', lead_operator_id: 'op-2', crew_operator_ids: ['op-1'] }, 'u-1', 'op-1'), true);
    assert.equal(isOwnActivityRow({ logged_by: 'u-2', lead_operator_id: 'op-2', crew_operator_ids: ['op-3'] }, 'u-1', 'op-1'), false);
  });
});

describe('staff phone privacy helpers', () => {
  it('blocks viewer role from reading staff phones while permitting active operational roles', () => {
    assert.equal(canViewStaffPhones('viewer'), false);
    assert.equal(canViewStaffPhones(''), false);
    assert.equal(canViewStaffPhones(null), false);
    for (const role of ['admin', 'scheduler', 'manager', 'operator']) {
      assert.equal(canViewStaffPhones(role), true, role);
    }
  });

  it('maps RPC phone records cleanly onto operators and profiles and strips phones when disallowed', () => {
    const maps = buildStaffPhoneMaps([
      { entity_type: 'operator', entity_id: 'op-1', phone_number: '09171234567' },
      { entity_type: 'user_profile', entity_id: 'u-1', phone_number: '09187654321' },
    ]);
    const opsAllowed = attachPhoneNumbers(
      [{ id: 'op-1', full_name: 'Juan' }, { id: 'op-2', full_name: 'Ana' }],
      maps.operatorPhones,
      true,
    );
    assert.deepEqual(opsAllowed, [
      { id: 'op-1', full_name: 'Juan', phone_number: '09171234567' },
      { id: 'op-2', full_name: 'Ana', phone_number: null },
    ]);
    const opsBlocked = attachPhoneNumbers([{ id: 'op-1', full_name: 'Juan' }], maps.operatorPhones, false);
    assert.deepEqual(opsBlocked, [{ id: 'op-1', full_name: 'Juan', phone_number: null }]);
    assert.equal(maps.userProfilePhones.get('u-1'), '09187654321');
  });
});
