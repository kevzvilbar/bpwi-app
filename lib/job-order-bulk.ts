import { parse12DigitAccount } from './activity-types.ts';

/**
 * Bulk job-order intake for billing-issued disconnection / reconnection lists.
 *
 * Pure parsing + validation (no `@/` imports) so Node's native test runner executes it directly.
 * A pasted Excel selection (tab-separated) or a CSV file becomes one row per account:
 * JO number + account number are required; site/village/phase, block and lot are taken from the
 * columns when present, otherwise decoded from a clean 12-character account number.
 */

export const BULK_JO_MAX_ROWS = 300;
export const BULK_JO_ACTIVITY_TYPES = ['disconnection', 'reconnection'] as const;
export type BulkJoActivityType = (typeof BULK_JO_ACTIVITY_TYPES)[number];

export type BulkJoColumn = 'jo' | 'account' | 'site' | 'block' | 'lot' | 'blocklot' | 'name';

/** Column order assumed when the pasted text has no header row. */
export const BULK_JO_DEFAULT_COLUMNS: readonly BulkJoColumn[] = ['jo', 'account', 'site', 'block', 'lot', 'name'];

const HEADER_SYNONYMS: Record<BulkJoColumn, readonly string[]> = {
  jo: ['jo', 'jono', 'jonumber', 'jono.', 'joborder', 'joborderno', 'joborderno.', 'jobordernumber', 'orderno', 'ordernumber'],
  account: ['account', 'accountno', 'accountno.', 'accountnumber', 'acct', 'acctno', 'acctno.', 'acctnumber', 'accounts'],
  site: ['site', 'village', 'phase', 'area', 'areasite', 'sitevillagephase', 'villagephase', 'sitevillage', 'subdivision', 'location'],
  block: ['block', 'blk', 'blockno', 'blockno.'],
  lot: ['lot', 'lotno', 'lotno.'],
  blocklot: ['blocklot', 'blklot', 'blockandlot'],
  name: ['name', 'accountname', 'customer', 'customername', 'consumer', 'consumername'],
};

export interface BulkJoRow {
  /** 1-based position within the pasted data (header row excluded). */
  line: number;
  joNumber: string;
  accountNumber: string;
  accountName: string;
  site: string;
  blockLot: string;
  errors: string[];
  warnings: string[];
}

export interface BulkJoParseResult {
  rows: BulkJoRow[];
  /** Columns in the order they were read (from the header, or the default order). */
  columns: BulkJoColumn[];
  hadHeader: boolean;
  truncated: boolean;
  /** Set when the text could not be read at all (nothing usable). */
  fatal: string | null;
}

export interface BulkJoValidationContext {
  /** JO numbers already in the system (compared case-insensitively). */
  existingJoNumbers: ReadonlySet<string>;
  /** Accounts that already have an open job order of the same activity type (normalized). */
  openAccountKeys: ReadonlySet<string>;
}

export function normalizeJoNumber(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function joNumberKey(raw: string): string {
  return normalizeJoNumber(raw).toUpperCase();
}

export function accountKey(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

function headerKey(cell: string): string {
  return cell.toLowerCase().replace(/[^a-z0-9.]/g, '').replace(/\.$/, '');
}

function matchHeaderCell(cell: string): BulkJoColumn | null {
  const key = headerKey(cell);
  if (!key) return null;
  for (const [col, names] of Object.entries(HEADER_SYNONYMS) as [BulkJoColumn, readonly string[]][]) {
    if (names.some((n) => n.replace(/\.$/, '') === key)) return col;
  }
  return null;
}

/** Splits one line on the delimiter used by the data (tab > semicolon > pipe > comma), honouring "quotes". */
function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

function detectDelimiter(sampleLines: string[]): string {
  const sample = sampleLines.join('\n');
  for (const d of ['\t', ';', '|']) {
    if (sample.includes(d)) return d;
  }
  return ',';
}

/** Pads purely numeric block/lot values to 3 digits so they sort and match the decoded `Block 004 Lot 009` form. */
export function normalizeBlockOrLot(raw: string): string {
  const v = raw.trim().replace(/^(block|blk|lot)\.?\s*/i, '');
  if (/^\d{1,3}$/.test(v)) return v.padStart(3, '0');
  return v;
}

function composeBlockLot(block: string, lot: string, blockLotRaw: string): string {
  const b = normalizeBlockOrLot(block);
  const l = normalizeBlockOrLot(lot);
  if (b && l) return `Block ${b} Lot ${l}`;
  if (b) return `Block ${b}`;
  if (l) return `Lot ${l}`;
  return blockLotRaw.trim();
}

/**
 * Reads pasted / uploaded text into rows. Never throws; unreadable input is reported through `fatal`
 * and per-row problems through `errors` (see {@link validateBulkJoRows}).
 */
export function parseBulkJoText(raw: string): BulkJoParseResult {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^﻿/, ''))
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { rows: [], columns: [...BULK_JO_DEFAULT_COLUMNS], hadHeader: false, truncated: false, fatal: 'Paste or upload at least one row.' };
  }

  const delimiter = detectDelimiter(lines.slice(0, 5));
  const first = splitLine(lines[0], delimiter);
  const headerCols = first.map(matchHeaderCell);
  // A header row is recognised when it names both the JO and the account column.
  const hadHeader = headerCols.includes('jo') && headerCols.includes('account');

  // Unrecognised header cells are ignored ('skip'); without a header the default column order is assumed.
  const columns: (BulkJoColumn | 'skip')[] = hadHeader
    ? headerCols.map((c) => c ?? 'skip')
    : [...BULK_JO_DEFAULT_COLUMNS];

  const dataLines = hadHeader ? lines.slice(1) : lines;
  const truncated = dataLines.length > BULK_JO_MAX_ROWS;
  const used = truncated ? dataLines.slice(0, BULK_JO_MAX_ROWS) : dataLines;

  const rows: BulkJoRow[] = used.map((line, idx) => {
    const cells = splitLine(line, delimiter);
    const pick = (col: BulkJoColumn): string => {
      const at = columns.indexOf(col);
      return at >= 0 ? (cells[at] ?? '').trim() : '';
    };
    const joNumber = normalizeJoNumber(pick('jo'));
    const accountNumber = pick('account').replace(/\s+/g, ' ').trim();
    const decoded = parse12DigitAccount(accountNumber);
    const site = pick('site') || (decoded ? `Phase ${decoded.phaseCode}` : '');
    const blockLot = composeBlockLot(pick('block'), pick('lot'), pick('blocklot')) || decoded?.blockLotFormatted || '';
    return {
      line: idx + 1,
      joNumber,
      accountNumber,
      accountName: pick('name'),
      site,
      blockLot,
      errors: [],
      warnings: [],
    };
  });

  return {
    rows,
    columns: columns.filter((c): c is BulkJoColumn => c !== 'skip'),
    hadHeader,
    truncated,
    fatal: null,
  };
}

/** Adds per-row errors (block the row) and warnings (informational) in place and returns the same rows. */
export function validateBulkJoRows(rows: BulkJoRow[], ctx: BulkJoValidationContext): BulkJoRow[] {
  const seenJo = new Map<string, number>();
  const seenAccount = new Map<string, number>();
  for (const row of rows) {
    row.errors = [];
    row.warnings = [];

    if (!row.joNumber) {
      row.errors.push('JO number is missing');
    } else {
      if (row.joNumber.length > 40) row.errors.push('JO number is longer than 40 characters');
      const key = joNumberKey(row.joNumber);
      if (key === 'AUTO') row.errors.push('JO number must come from billing (AUTO is not allowed here)');
      const firstLine = seenJo.get(key);
      if (firstLine !== undefined) row.errors.push(`Same JO number as row ${firstLine}`);
      else seenJo.set(key, row.line);
      if (ctx.existingJoNumbers.has(key)) row.errors.push('JO number already exists');
    }

    if (!row.accountNumber) {
      row.errors.push('Account number is missing');
    } else {
      const key = accountKey(row.accountNumber);
      const firstLine = seenAccount.get(key);
      if (firstLine !== undefined) row.warnings.push(`Account also on row ${firstLine}`);
      else seenAccount.set(key, row.line);
      if (ctx.openAccountKeys.has(key)) row.warnings.push('Account already has an open job order of this type');
    }

    if (!row.site && !row.blockLot) {
      row.warnings.push('No site / block / lot — the crew will not see where this is');
    } else if (!row.blockLot) {
      row.warnings.push('No block / lot');
    }
  }
  return rows;
}

export function bulkJoTitle(activityType: BulkJoActivityType, row: Pick<BulkJoRow, 'accountNumber' | 'blockLot'>): string {
  const label = activityType === 'disconnection' ? 'Disconnection' : 'Reconnection';
  return [label, row.accountNumber, row.blockLot].filter(Boolean).join(' · ');
}

export interface BulkJoSummary {
  total: number;
  ready: number;
  blocked: number;
  withWarnings: number;
}

export function summarizeBulkJoRows(rows: readonly BulkJoRow[]): BulkJoSummary {
  const blocked = rows.filter((r) => r.errors.length > 0).length;
  return {
    total: rows.length,
    ready: rows.length - blocked,
    blocked,
    withWarnings: rows.filter((r) => r.errors.length === 0 && r.warnings.length > 0).length,
  };
}

export interface BulkJoInsertDefaults {
  organizationId: string;
  userId: string;
  activityType: BulkJoActivityType;
  priority: 'low' | 'medium' | 'high';
  areaCodeId: string | null;
  /** ISO timestamp or null. */
  deadlineIso: string | null;
  estimatedHours: number;
  batchLabel: string;
  preparedSignatureData: string | null;
}

/** Builds the `job_orders` insert bodies for the rows that passed validation. No operators are assigned (avoids one notification per JO per operator). */
export function buildBulkJoInsertRows(rows: readonly BulkJoRow[], d: BulkJoInsertDefaults): Record<string, unknown>[] {
  const batch = d.batchLabel.trim();
  return rows
    .filter((r) => r.errors.length === 0)
    .map((r) => ({
      organization_id: d.organizationId,
      jo_number: r.joNumber,
      title: bulkJoTitle(d.activityType, r),
      activity_type: d.activityType,
      priority: d.priority,
      area_code_id: d.areaCodeId,
      site_or_well: r.site || null,
      block_lot: r.blockLot || null,
      account_number: r.accountNumber,
      account_name: r.accountName || null,
      contact_number: null,
      description: batch ? `Batch: ${batch}` : null,
      assigned_operator_ids: [] as string[],
      deadline: d.deadlineIso,
      estimated_hours: d.estimatedHours,
      status: 'pending' as const,
      created_by: d.userId,
      prepared_signature_data: d.preparedSignatureData,
      is_sample: false,
    }));
}
