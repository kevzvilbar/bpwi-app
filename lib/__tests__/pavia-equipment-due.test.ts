import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BAG_FILTER_MAX_DAYS, MMF_BACKWASH_MAX_DAYS, classifyDue, mergeLastEverDates } from '../pavia-plant/equipment-due.ts';
import type { PaviaAssetHealth } from '../pavia-plant/types.ts';
import { BAG_FILTER_ACTIVITY_TYPE } from '../bag-filter.ts';

const TODAY = '2026-12-20';

describe('classifyDue', () => {
  it('uses the plant limits: MMF daily, bag filter 5 days', () => {
    assert.equal(MMF_BACKWASH_MAX_DAYS, 1);
    assert.equal(BAG_FILTER_MAX_DAYS, 5);
  });

  it('MMF: today is ok, yesterday is the last allowed day, two days is overdue by 1', () => {
    assert.deepEqual(classifyDue('2026-12-20', TODAY, 1), { state: 'ok', days: 0, overdueBy: 0 });
    assert.deepEqual(classifyDue('2026-12-19', TODAY, 1), { state: 'due', days: 1, overdueBy: 0 });
    assert.deepEqual(classifyDue('2026-12-18', TODAY, 1), { state: 'overdue', days: 2, overdueBy: 1 });
  });

  it('bag filter: due on day 5, overdue from day 6', () => {
    assert.equal(classifyDue('2026-12-16', TODAY, 5).state, 'ok');
    assert.equal(classifyDue('2026-12-15', TODAY, 5).state, 'due');
    assert.deepEqual(classifyDue('2026-12-14', TODAY, 5), { state: 'overdue', days: 6, overdueBy: 1 });
  });

  it('treats missing or invalid dates as never logged and a future date as today', () => {
    assert.equal(classifyDue(null, TODAY, 1).state, 'never');
    assert.equal(classifyDue(undefined, TODAY, 1).state, 'never');
    assert.equal(classifyDue('not-a-date', TODAY, 1).state, 'never');
    assert.deepEqual(classifyDue('2026-12-22', TODAY, 1), { state: 'ok', days: 0, overdueBy: 0 });
  });
});

function health(): PaviaAssetHealth {
  const mmf = (unitName: 'MMF 1' | 'MMF 2', last: string | null) => ({
    unitName, runs: last ? 1 : 0, totalBackwashM3: 0, lastBackwashDate: last, daysSinceBackwash: null,
    latestDeltaPsi: null, latestEndTurbidityNtu: null, latestClarity: null,
  });
  const bf = (housing: string, last: string | null) => ({
    housing, mmfGroup: 'MMF 1' as const, lastChangedDate: last, daysSinceChange: null, lastMode: 'unlogged' as const, swapCount: 0,
  });
  return { mmfUnits: [mmf('MMF 1', '2026-12-18'), mmf('MMF 2', null)], bfHousings: [bf('BF1', null), bf('BF2', '2026-12-19')] } as unknown as PaviaAssetHealth;
}

describe('mergeLastEverDates', () => {
  it('fills units that had nothing in the period and never lowers a newer period date', () => {
    const out = mergeLastEverDates(health(), [
      { task: 'backwash', unit_name: 'MMF 1', log_date: '2026-12-10' },
      { task: 'backwash', unit_name: 'MMF 2', log_date: '2026-11-30' },
      { task: 'backwash', unit_name: 'MMF 2', log_date: '2026-11-15' },
      { task: BAG_FILTER_ACTIVITY_TYPE, unit_name: 'BF1', log_date: '2026-12-01' },
      { task: BAG_FILTER_ACTIVITY_TYPE, unit_name: 'BF2', log_date: '2026-12-02' },
      { task: 'backwash', unit_name: '', log_date: '2026-12-19' },
      { task: 'water_sampling', unit_name: '', log_date: '2026-12-19' },
    ]);
    assert.deepEqual(out.mmfUnits.map((u) => u.lastEverDate), ['2026-12-18', '2026-11-30']);
    assert.deepEqual(out.bfHousings.map((h) => h.lastEverDate), ['2026-12-01', '2026-12-19']);
    assert.equal(out.mmfUnits[1].lastBackwashDate, null, 'period figures stay untouched');
  });

  it('returns the same object when there is no history', () => {
    const h = health();
    assert.equal(mergeLastEverDates(h, null), h);
    assert.equal(mergeLastEverDates(h, []), h);
  });
});
