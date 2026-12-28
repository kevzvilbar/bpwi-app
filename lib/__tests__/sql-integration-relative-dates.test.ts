import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { manilaToday, recentDate, shiftDate } from './sql-integration/context.ts';

describe('relative scenario dates for the SQL tests', () => {
  it('lands on a Thursday 1-8 days back, whatever day it runs', () => {
    for (let i = 0; i < 800; i += 1) {
      const now = new Date(Date.UTC(2026, 0, 1) + i * 86400000 + 5 * 3600000);
      const today = manilaToday(now);
      const thursday = recentDate(0, now);
      assert.equal(new Date(`${thursday}T00:00:00Z`).getUTCDay(), 4, `${today} -> ${thursday}`);
      const back = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${thursday}T00:00:00Z`)) / 86400000;
      assert.ok(back >= 1 && back <= 7, `${today} is ${back} days after ${thursday}`);
      const oldest = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${recentDate(-5, now)}T00:00:00Z`)) / 86400000;
      assert.ok(oldest <= 12, 'the oldest offset used by a scenario stays inside the window that withWideEntryWindow() allows');
    }
  });

  it('shifts across month ends', () => {
    assert.equal(shiftDate('2026-12-31', 1), '2027-01-01');
    assert.equal(shiftDate('2027-03-01', -1), '2027-02-28');
  });

  it('keeps literal activity dates out of the scenarios that insert activities', () => {
    // The database only accepts recent activity dates from non-admins, so a literal date goes stale. Use recentDate().
    const dir = path.resolve('lib/__tests__/sql-integration');
    const allowed = new Set(['field-registers.ts']); // deliberately ancient, tests the "too old" rule
    const offenders: string[] = [];
    for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !allowed.has(f))) {
      const src = fs.readFileSync(path.join(dir, name), 'utf8');
      for (const m of src.matchAll(/insert into (?:public\.)?daily_activities\b[^`]*`/g)) {
        if (/'20\d\d-\d\d-\d\d'/.test(m[0])) offenders.push(`${name}:${src.slice(0, m.index).split('\n').length}`);
      }
    }
    assert.deepEqual(offenders, []);
  });
});
