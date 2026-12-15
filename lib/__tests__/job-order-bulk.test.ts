import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  BULK_JO_MAX_ROWS,
  buildBulkJoInsertRows,
  bulkJoTitle,
  detectDelimiter,
  groupBulkJoRowsByArea,
  normalizeBlockOrLot,
  parseBulkJoText,
  resolveRowOperatorIds,
  summarizeBulkJoRows,
  validateBulkJoRows,
  type BulkJoInsertDefaults,
  type BulkJoOperatorOption,
} from '../job-order-bulk.ts';

const NONE = { existingJoNumbers: new Set<string>(), openAccountKeys: new Set<string>() };
const OPS: BulkJoOperatorOption[] = [
  { id: 'op-1', full_name: 'Juan Dela Cruz' },
  { id: 'op-2', full_name: 'Maria Santos' },
  { id: 'op-3', full_name: 'Pedro Reyes' },
];

describe('parseBulkJoText & delimiter detection', () => {
  it('reads tab-separated Excel paste without a header in the default column order', () => {
    const r = parseBulkJoText('JO-1001\t001002003004\tPhase 2\t4\t9\tJuan Dela Cruz\nJO-1002\t001002003005\tPhase 2\t4\t10');
    assert.equal(r.hadHeader, false);
    assert.equal(r.delimiter, '\t');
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
    assert.equal(r.delimiter, ',');
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].joNumber, 'B-77');
    assert.equal(r.rows[0].accountNumber, 'PRR003-0001');
    assert.equal(r.rows[0].site, 'Sunrise Homes');
    assert.equal(r.rows[0].blockLot, 'Block 004 Lot 009');
    assert.equal(r.rows[0].areaCode, 'PRR');
  });

  it('prefers consistent comma CSV even when a customer name contains a stray semicolon', () => {
    const sample = 'jo,account,name\nJ1,BAR001,Dela Cruz; Juan\nJ2,LEG001,Maria Santos';
    assert.equal(detectDelimiter(sample.split('\n')), ',');
    const r = parseBulkJoText(sample);
    assert.equal(r.delimiter, ',');
    assert.equal(r.rows[0].accountName, 'Dela Cruz; Juan');
    assert.equal(r.rows[0].areaCode, 'BAR');
    assert.equal(r.rows[1].areaCode, 'LEG');
  });

  it('accepts semicolon and pipe delimiters automatically and via explicit override', () => {
    const a = parseBulkJoText('jo;account;site;blocklot\nJ1;ACC1;Ph 1;Block 4 Lot 9');
    assert.equal(a.delimiter, ';');
    assert.equal(a.rows[0].blockLot, 'Block 4 Lot 9');
    const b = parseBulkJoText('J2|ACC2|Ph 2|5|6');
    assert.equal(b.delimiter, '|');
    assert.equal(b.rows[0].blockLot, 'Block 005 Lot 006');
    const forced = parseBulkJoText('jo|account\nJ3|DHP001', { delimiter: '|' });
    assert.equal(forced.delimiter, '|');
    assert.equal(forced.rows[0].joNumber, 'J3');
    assert.equal(forced.rows[0].areaCode, 'DHP');
  });

  it('detects areaCode from 3-char account prefixes (BAR, PRR, PR2, DHP, LEG) and site fallback', () => {
    const paste = [
      'JO-1\tBARSO2',
      'JO-2\tPRR003-0001',
      'JO-3\tPR2001-0002',
      'JO-4\tDHP001-0003',
      'JO-5\tLEG0S2-0004',
      'JO-6\t001002003004\tSta. Barbara Phase 1',
      'JO-7\tCUSTOM-99',
    ].join('\n');
    const r = parseBulkJoText(paste);
    assert.deepEqual(
      r.rows.map((row) => row.areaCode),
      ['BAR', 'PRR', 'PR2', 'DHP', 'LEG', 'BAR', null],
    );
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
    assert.equal(r.rows[0].areaCode, 'BAR');
  });

  it('matches optional Fieldman column and warns on unrecognized fieldmen', () => {
    const paste = 'JO No.\tAccount No.\tFieldman\nJO-1\tBAR001\tJuan Dela Cruz / Santos\nJO-2\tLEG001\tGhost Worker';
    const r = parseBulkJoText(paste, { operators: OPS });
    validateBulkJoRows(r.rows, NONE);
    assert.deepEqual(r.rows[0].assignedOperatorIds, ['op-1', 'op-2']);
    assert.deepEqual(r.rows[0].unmatchedAssignees, []);
    assert.deepEqual(r.rows[1].assignedOperatorIds, []);
    assert.ok(r.rows[1].warnings.some((w) => w.includes('Unknown fieldman: "Ghost Worker"')));
  });

  it('honours quoted cells containing the delimiter and strips a BOM', () => {
    const r = parseBulkJoText('\uFEFFjo,account,name\nJ9,ACC9,"Dela Cruz, Juan"');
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

describe('validateBulkJoRows & groupBulkJoRowsByArea', () => {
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

  it('groups rows in canonical area order (BAR, PRR, PR2, DHP, LEG, UNASSIGNED) with ready/blocked counts', () => {
    const rows = validateBulkJoRows(
      parseBulkJoText('J1\tLEG001\nJ2\tBAR001\nJ2\tBAR002\nJ3\tUNKNOWN').rows,
      NONE,
    );
    const groups = groupBulkJoRowsByArea(rows);
    assert.deepEqual(
      groups.map((g) => ({ area: g.areaKey, total: g.rows.length, ready: g.readyCount, blocked: g.blockedCount })),
      [
        { area: 'BAR', total: 2, ready: 1, blocked: 1 },
        { area: 'LEG', total: 1, ready: 1, blocked: 0 },
        { area: 'UNASSIGNED', total: 1, ready: 1, blocked: 0 },
      ],
    );
  });
});

describe('buildBulkJoInsertRows & crew resolution', () => {
  const defaults: BulkJoInsertDefaults = {
    organizationId: 'org-1',
    userId: 'user-1',
    activityType: 'disconnection',
    priority: 'medium',
    areaCodeId: 'fallback-area',
    stationAreas: [
      { id: 'area-bar', code: 'BAR' },
      { id: 'area-leg', code: 'LEG' },
    ],
    deadlineIso: '2026-12-16T15:59:00.000Z',
    estimatedHours: 24,
    batchLabel: ' Disc list 15 Dec ',
    preparedSignatureData: null,
  };

  it('builds insert bodies only for valid rows, defaulting to unassigned when no crew is picked', () => {
    const rows = validateBulkJoRows(parseBulkJoText('J1\t001002003004\nJ1\tA2').rows, NONE);
    const body = buildBulkJoInsertRows(rows, defaults);
    assert.equal(body.length, 1);
    assert.equal(body[0].jo_number, 'J1');
    assert.equal(body[0].activity_type, 'disconnection');
    assert.equal(body[0].created_by, 'user-1');
    assert.equal(body[0].area_code_id, 'fallback-area');
    assert.deepEqual(body[0].assigned_operator_ids, []);
    assert.equal(body[0].description, 'Batch: Disc list 15 Dec');
    assert.equal(body[0].block_lot, 'Block 003 Lot 004');
    assert.equal(body[0].is_sample, false);
    assert.equal(body[0].title, 'Disconnection · 001002003004 · Block 003 Lot 004');
  });

  it('resolves per-row area_code_id and follows override > CSV assignee > area crew precedence', () => {
    const parsed = parseBulkJoText(
      'JO No.\tAccount No.\tFieldman\nJ1\tBAR001\t\nJ2\tBAR002\tMaria Santos\nJ3\tBAR003\t\nJ4\tLEG001\t\nJ5\tOTHER1\t',
      { operators: OPS },
    );
    const rows = validateBulkJoRows(parsed.rows, NONE);
    const areaOperatorIds = { BAR: ['op-1'], LEG: ['op-3'] } as const;
    const rowOperatorOverrides = { 3: [] as string[], 4: ['op-2'] };

    assert.deepEqual(resolveRowOperatorIds(rows[0], areaOperatorIds, rowOperatorOverrides), ['op-1']);
    assert.deepEqual(resolveRowOperatorIds(rows[1], areaOperatorIds, rowOperatorOverrides), ['op-2']);
    assert.deepEqual(resolveRowOperatorIds(rows[2], areaOperatorIds, rowOperatorOverrides), []);
    assert.deepEqual(resolveRowOperatorIds(rows[3], areaOperatorIds, rowOperatorOverrides), ['op-2']);
    assert.deepEqual(resolveRowOperatorIds(rows[4], areaOperatorIds, rowOperatorOverrides), []);

    const body = buildBulkJoInsertRows(rows, { ...defaults, areaOperatorIds, rowOperatorOverrides });
    assert.deepEqual(
      body.map((b) => ({ jo: b.jo_number, area: b.area_code_id, ops: b.assigned_operator_ids })),
      [
        { jo: 'J1', area: 'area-bar', ops: ['op-1'] },
        { jo: 'J2', area: 'area-bar', ops: ['op-2'] },
        { jo: 'J3', area: 'area-bar', ops: [] },
        { jo: 'J4', area: 'area-leg', ops: ['op-2'] },
        { jo: 'J5', area: 'fallback-area', ops: [] },
      ],
    );
  });

  it('titles reconnections and normalises block/lot values', () => {
    assert.equal(bulkJoTitle('reconnection', { accountNumber: 'A1', blockLot: '' }), 'Reconnection · A1');
    assert.equal(normalizeBlockOrLot('Blk. 4'), '004');
    assert.equal(normalizeBlockOrLot('12A'), '12A');
  });
});
