import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BULK_JO_MAX_ROWS,
  buildBulkJoInsertRows,
  bulkJoTitle,
  normalizeBlockOrLot,
  parseBulkJoText,
  summarizeBulkJoRows,
  validateBulkJoRows,
  type BulkJoInsertDefaults,
} from '../job-order-bulk.ts';

const NONE = { existingJoNumbers: new Set<string>(), openAccountKeys: new Set<string>() };

describe('parseBulkJoText', () => {
  it('reads tab-separated Excel paste without a header in the default column order', () => {
    const r = parseBulkJoText('JO-1001\t001002003004\tPhase 2\t4\t9\tJuan Dela Cruz\nJO-1002\t001002003005\tPhase 2\t4\t10');
    assert.equal(r.hadHeader, false);
    assert.equal(r.rows.length, 2);
    assert.deepEqual(
      { jo: r.rows[0].joNumber, acct: r.rows[0].accountNumber, site: r.rows[0].site, bl: r.rows[0].blockLot, name: r.rows[0].accountName },
      { jo: 'JO-1001', acct: '001002003004', site: 'Phase 2', bl: 'Block 004 Lot 009', name: 'Juan Dela Cruz' },
    );
    assert.equal(r.rows[1].blockLot, 'Block 004 Lot 010');
  });

  it('uses a header row in any column order and ignores unknown columns', () => {
    const r = parseBulkJoText('Lot,Remarks,Account No.,JO No.,Village,Block\n9,x,PRR003-0001,B-77,Sunrise Homes,4');
    assert.equal(r.hadHeader, true);
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].joNumber, 'B-77');
    assert.equal(r.rows[0].accountNumber, 'PRR003-0001');
    assert.equal(r.rows[0].site, 'Sunrise Homes');
    assert.equal(r.rows[0].blockLot, 'Block 004 Lot 009');
  });

  it('accepts a combined Block/Lot column and semicolon or pipe delimiters', () => {
    const a = parseBulkJoText('jo;account;site;blocklot\nJ1;ACC1;Ph 1;Block 4 Lot 9');
    assert.equal(a.rows[0].blockLot, 'Block 4 Lot 9');
    const b = parseBulkJoText('J2|ACC2|Ph 2|5|6');
    assert.equal(b.rows[0].blockLot, 'Block 005 Lot 006');
  });

  it('decodes phase, block and lot from a clean 12-character account number when columns are blank', () => {
    const r = parseBulkJoText('JO-5\t001002003004');
    assert.equal(r.rows[0].site, 'Phase 002');
    assert.equal(r.rows[0].blockLot, 'Block 003 Lot 004');
  });

  it('keeps legacy account formats and leaves location blank when it cannot be decoded', () => {
    const r = parseBulkJoText('JO-6\tBARSO2');
    assert.equal(r.rows[0].accountNumber, 'BARSO2');
    assert.equal(r.rows[0].site, '');
    assert.equal(r.rows[0].blockLot, '');
  });

  it('honours quoted cells containing the delimiter and strips a BOM', () => {
    const r = parseBulkJoText('﻿jo,account,name\nJ9,ACC9,"Dela Cruz, Juan"');
    assert.equal(r.rows[0].accountName, 'Dela Cruz, Juan');
  });

  it('reports empty input and caps very long pastes', () => {
    assert.ok(parseBulkJoText('  \n \n').fatal);
    const many = Array.from({ length: BULK_JO_MAX_ROWS + 5 }, (_, i) => `J${i}\tA${i}`).join('\n');
    const r = parseBulkJoText(many);
    assert.equal(r.truncated, true);
    assert.equal(r.rows.length, BULK_JO_MAX_ROWS);
  });
});

describe('validateBulkJoRows', () => {
  it('requires JO and account numbers and rejects AUTO', () => {
    const rows = validateBulkJoRows(parseBulkJoText('\tA1\nJ2\t\nAUTO\tA3').rows, NONE);
    assert.deepEqual(rows[0].errors, ['JO number is missing']);
    assert.deepEqual(rows[1].errors, ['Account number is missing']);
    assert.match(rows[2].errors[0], /AUTO/);
  });

  it('flags duplicates inside the paste and JO numbers that already exist (case-insensitive)', () => {
    const rows = validateBulkJoRows(parseBulkJoText('jo-1\tA1\nJO-1\tA2\nJO-2\tA3').rows, {
      existingJoNumbers: new Set(['JO-2']),
      openAccountKeys: new Set(),
    });
    assert.deepEqual(rows[0].errors, []);
    assert.match(rows[1].errors[0], /Same JO number as row 1/);
    assert.match(rows[2].errors[0], /already exists/);
  });

  it('warns, without blocking, on repeated or already-open accounts and missing location', () => {
    const rows = validateBulkJoRows(parseBulkJoText('J1\tAC-1\nJ2\tAC 1\nJ3\tAC-9').rows, {
      existingJoNumbers: new Set(),
      openAccountKeys: new Set(['AC9']),
    });
    assert.deepEqual(rows.map((r) => r.errors.length), [0, 0, 0]);
    assert.ok(rows[1].warnings.some((w) => /also on row 1/.test(w)));
    assert.ok(rows[2].warnings.some((w) => /open job order/.test(w)));
    assert.ok(rows[0].warnings.some((w) => /No site/.test(w)));
  });

  it('summarises ready, blocked and warned rows', () => {
    const rows = validateBulkJoRows(parseBulkJoText('J1\tA1\tPh1\t1\t1\nJ1\tA2\tPh1\t1\t2\nJ3\tA3').rows, NONE);
    assert.deepEqual(summarizeBulkJoRows(rows), { total: 3, ready: 2, blocked: 1, withWarnings: 1 });
  });
});

describe('buildBulkJoInsertRows', () => {
  const defaults: BulkJoInsertDefaults = {
    organizationId: 'org-1',
    userId: 'user-1',
    activityType: 'disconnection',
    priority: 'medium',
    areaCodeId: 'area-1',
    deadlineIso: '2026-12-16T15:59:00.000Z',
    estimatedHours: 24,
    batchLabel: ' Disc list 15 Dec ',
    preparedSignatureData: null,
  };

  it('builds insert bodies only for valid rows, with no operators assigned and the batch kept in the description', () => {
    const rows = validateBulkJoRows(parseBulkJoText('J1\t001002003004\nJ1\tA2').rows, NONE);
    const body = buildBulkJoInsertRows(rows, defaults);
    assert.equal(body.length, 1);
    assert.equal(body[0].jo_number, 'J1');
    assert.equal(body[0].activity_type, 'disconnection');
    assert.equal(body[0].created_by, 'user-1');
    assert.deepEqual(body[0].assigned_operator_ids, []);
    assert.equal(body[0].description, 'Batch: Disc list 15 Dec');
    assert.equal(body[0].block_lot, 'Block 003 Lot 004');
    assert.equal(body[0].is_sample, false);
    assert.equal(body[0].title, 'Disconnection · 001002003004 · Block 003 Lot 004');
  });

  it('titles reconnections and normalises block/lot values', () => {
    assert.equal(bulkJoTitle('reconnection', { accountNumber: 'A1', blockLot: '' }), 'Reconnection · A1');
    assert.equal(normalizeBlockOrLot('Blk. 4'), '004');
    assert.equal(normalizeBlockOrLot('12A'), '12A');
  });
});
