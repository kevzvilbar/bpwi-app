import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkUnusualDose, checkUnusualReading, notesWithReason, reasonFromNotes, type GuardRow } from '../reading-guard.ts';

const row = (day: number, value: number, extra: Partial<GuardRow> = {}): GuardRow => ({
  reading_date: `2026-12-${String(day).padStart(2, '0')}`, register_value: value,
  multiplier: 1, serial_no: 'A', status: 'verified', reset_note: null, ...extra,
});
const steady = [row(1, 0), row(2, 100), row(3, 200), row(4, 300), row(5, 400)]; // 100 a day
const check = (day: number, value: number, rows = steady) => checkUnusualReading(rows, row(day, value));

test('flags a jump or a drop beyond 50%, and accepts normal days', () => {
  assert.equal(check(6, 500), null);
  assert.equal(check(6, 550), null); // exactly +50%
  assert.equal(check(6, 1400)?.percent, 900);
  assert.equal(check(6, 400)?.percent, -100);
});

test('compares per day when readings were skipped', () => {
  assert.equal(check(8, 700), null); // 300 over 3 days
});

test('stays quiet without enough comparable history', () => {
  assert.equal(check(4, 5000, steady.slice(0, 3)), null);
  assert.equal(check(6, 399), null); // lower reading has its own explanation field
  assert.equal(checkUnusualReading(steady, row(6, 5000, { multiplier: 10 })), null);
  assert.equal(check(6, 5000, steady.map((r) => ({ ...r, status: 'flagged' }))), null);
});

test('one earlier typo does not move the typical volume', () => {
  const rows = [...steady, row(6, 5400), row(7, 5500)];
  assert.equal(check(8, 5600, rows), null);
});

test('dose check catches unit mix-ups but allows normal swings', () => {
  const past = [50, 50, 75, 40];
  assert.equal(checkUnusualDose(past, 120), null);
  assert.deepEqual(checkUnusualDose(past, 1250), { typical: 50 }); // sacks entered instead of kg
  assert.deepEqual(checkUnusualDose(past, 2), { typical: 50 });
  assert.equal(checkUnusualDose([50, 50], 1250), null);
});

test('the reason is one line of the remarks and leaves the rest alone', () => {
  const notes = notesWithReason('Outage 2h', 'Main flushing');
  assert.equal(notes, 'Outage 2h\nUnusual reading: Main flushing');
  assert.equal(reasonFromNotes(notes), 'Main flushing');
  assert.equal(notesWithReason(notes, ''), 'Outage 2h');
});
