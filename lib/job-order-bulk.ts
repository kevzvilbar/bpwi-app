import { parse12DigitAccount } from './activity-types.ts';
import { matchAccountServiceArea, type RealServiceAreaCode } from './site-topology.ts';

/**
 * Bulk job-order intake for billing-issued disconnection / reconnection lists.
 *
 * Pure parsing + validation (no `@/` imports) so Node's native test runner executes it directly.
 * A pasted Excel selection (tab-separated) or a CSV/TSV/PSV file becomes one row per account:
 * JO number + account number are required; service area (`BAR`, `PRR`, `PR2`, `DHP`, `LEG`),
 * site/village/phase, block, lot, and optional fieldmen are read from columns or decoded from the account.
 */

export const BULK_JO_MAX_ROWS = 300;
export const BULK_JO_ACTIVITY_TYPES = ['disconnection', 'reconnection'] as const;
export type BulkJoActivityType = (typeof BULK_JO_ACTIVITY_TYPES)[number];

export type BulkJoDelimiter = 'auto' | '\t' | ',' | ';' | '|';
export type BulkJoDetectedDelimiter = '\t' | ',' | ';' | '|';
export type BulkJoAreaKey = RealServiceAreaCode | 'UNASSIGNED';

export const BULK_JO_AREA_ORDER: readonly BulkJoAreaKey[] = ['BAR', 'PRR', 'PR2', 'DHP', 'LEG', 'UNASSIGNED'];

export type BulkJoColumn = 'jo' | 'account' | 'site' | 'block' | 'lot' | 'blocklot' | 'name' | 'assignee';

/** Column order assumed when the pasted text has no header row (keeps 6-column legacy compatibility). */
export const BULK_JO_DEFAULT_COLUMNS: readonly BulkJoColumn[] = ['jo', 'account', 'site', 'block', 'lot', 'name'];

const DELIMITER_PRIORITY: readonly BulkJoDetectedDelimiter[] = ['\t', ',', ';', '|'];

const HEADER_SYNONYMS: Record<BulkJoColumn, readonly string[]> = {
  jo: ['jo', 'jono', 'jonumber', 'jono.', 'joborder', 'joborderno', 'joborderno.', 'jobordernumber', 'orderno', 'ordernumber'],
  account: ['account', 'accountno', 'accountno.', 'accountnumber', 'acct', 'acctno', 'acctno.', 'acctnumber', 'accounts'],
  site: ['site', 'village', 'phase', 'area', 'areasite', 'sitevillagephase', 'villagephase', 'sitevillage', 'subdivision', 'location'],
  block: ['block', 'blk', 'blockno', 'blockno.'],
  lot: ['lot', 'lotno', 'lotno.'],
  blocklot: ['blocklot', 'blklot', 'blockandlot'],
  name: ['name', 'accountname', 'customer', 'customername', 'consumer', 'consumername'],
  assignee: ['fieldman', 'fieldmen', 'assigned', 'assignedto', 'assignee', 'personnel', 'operator', 'operators', 'crew', 'tech', 'technician'],
};

export interface BulkJoOperatorOption {
  id: string;
  full_name: string;
}

export interface BulkJoRow {
  /** 1-based position within the pasted data (header row excluded). */
  line: number;
  joNumber: string;
  accountNumber: string;
  accountName: string;
  site: string;
  blockLot: string;
  areaCode: RealServiceAreaCode | null;
  assignedOperatorIds: string[];
  unmatchedAssignees: string[];
  errors: string[];
  warnings: string[];
}

export interface BulkJoParseResult {
  rows: BulkJoRow[];
  /** Columns in the order they were read (from the header, or the default order). */
  columns: BulkJoColumn[];
  hadHeader: boolean;
  delimiter: BulkJoDetectedDelimiter;
  truncated: boolean;
  /** Set when the text could not be read at all (nothing usable). */
  fatal: string | null;
}

export interface BulkJoParseOptions {
  delimiter?: BulkJoDelimiter;
  operators?: readonly BulkJoOperatorOption[];
}

export interface BulkJoValidationContext {
  /** JO numbers already in the system (compared case-insensitively). */
  existingJoNumbers: ReadonlySet<string>;
  /** Accounts that already have an open job order of the same activity type (normalized). */
  openAccountKeys: ReadonlySet<string>;
}

export interface BulkJoAreaGroup {
  areaKey: BulkJoAreaKey;
  rows: BulkJoRow[];
  readyCount: number;
  blockedCount: number;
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

/** Splits one line on the chosen delimiter, honouring RFC-style "quoted" cells. */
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

/**
 * Scores candidate delimiters across up to 10 sample lines by how many rows split into >= 2 columns
 * and how consistent that column count is across rows (so a stray `;` inside a comma CSV does not win).
 */
export function detectDelimiter(sampleLines: readonly string[]): BulkJoDetectedDelimiter {
  const sample = sampleLines.slice(0, 10);
  let best: { delim: BulkJoDetectedDelimiter; multiLines: number; consistentLines: number; rank: number } | null = null;

  for (let rank = 0; rank < DELIMITER_PRIORITY.length; rank += 1) {
    const delim = DELIMITER_PRIORITY[rank];
    const counts = sample.map((line) => splitLine(line, delim).length).filter((c) => c >= 2);
    const multiLines = counts.length;
    if (multiLines === 0) continue;

    const freq = new Map<number, number>();
    let consistentLines = 0;
    for (const c of counts) {
      const next = (freq.get(c) ?? 0) + 1;
      freq.set(c, next);
      if (next > consistentLines) consistentLines = next;
    }

    if (
      !best ||
      multiLines > best.multiLines ||
      (multiLines === best.multiLines && consistentLines > best.consistentLines) ||
      (multiLines === best.multiLines && consistentLines === best.consistentLines && rank < best.rank)
    ) {
      best = { delim, multiLines, consistentLines, rank };
    }
  }

  return best?.delim ?? ',';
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

export function inferBulkJoAreaCode(accountNumber: string, site: string): RealServiceAreaCode | null {
  const fromAccount = matchAccountServiceArea(accountNumber);
  if (fromAccount) return fromAccount.code;
  const s = site.trim();
  if (!s) return null;
  if (/\bbar\b|sta\.?\s*barbara/i.test(s)) return 'BAR';
  if (/\bpr2\b/i.test(s)) return 'PR2';
  if (/\bprr\b/i.test(s)) return 'PRR';
  if (/\bdhp\b/i.test(s)) return 'DHP';
  if (/\bleg\b|leganes/i.test(s)) return 'LEG';
  return null;
}

function resolveAssigneesFromCell(
  rawCell: string,
  operators: readonly BulkJoOperatorOption[] | undefined,
): { ids: string[]; unmatched: string[] } {
  const trimmed = rawCell.trim();
  if (!trimmed || !operators) return { ids: [], unmatched: [] };
  const tokens = trimmed
    .split(/[,/&;]+/)
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const ids: string[] = [];
  const unmatched: string[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const key = token.toLowerCase();
    const exact = operators.filter((op) => op.full_name.replace(/\s+/g, ' ').trim().toLowerCase() === key);
    const chosen =
      exact.length === 1
        ? exact[0]
        : exact.length === 0
          ? (() => {
              const partial = operators.filter((op) =>
                op.full_name.replace(/\s+/g, ' ').trim().toLowerCase().includes(key),
              );
              return partial.length === 1 ? partial[0] : null;
            })()
          : null;

    if (chosen) {
      if (!seen.has(chosen.id)) {
        seen.add(chosen.id);
        ids.push(chosen.id);
      }
    } else {
      unmatched.push(token);
    }
  }
  return { ids, unmatched };
}

/**
 * Reads pasted / uploaded text into rows. Never throws; unreadable input is reported through `fatal`
 * and per-row problems through `errors` (see {@link validateBulkJoRows}).
 */
export function parseBulkJoText(raw: string, opts: BulkJoParseOptions = {}): BulkJoParseResult {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^\uFEFF/, ''))
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { rows: [], columns: [...BULK_JO_DEFAULT_COLUMNS], hadHeader: false, delimiter: ',', truncated: false, fatal: 'Paste or upload at least one row.' };
  }

  const delimiter: BulkJoDetectedDelimiter = opts.delimiter && opts.delimiter !== 'auto' ? opts.delimiter : detectDelimiter(lines);
  const first = splitLine(lines[0], delimiter);
  const headerCols = first.map(matchHeaderCell);
  // A header row is recognised when it names both the JO and the account column.
  const hadHeader = headerCols.includes('jo') && headerCols.includes('account');
  // Unrecognised header cells are ignored ('skip'); without a header the default column order is assumed.
  const columns: (BulkJoColumn | 'skip')[] = hadHeader ? headerCols.map((c) => c ?? 'skip') : [...BULK_JO_DEFAULT_COLUMNS];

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
    const { ids: assignedOperatorIds, unmatched: unmatchedAssignees } = resolveAssigneesFromCell(pick('assignee'), opts.operators);
    return {
      line: idx + 1,
      joNumber,
      accountNumber,
      accountName: pick('name'),
      site,
      blockLot,
      areaCode: inferBulkJoAreaCode(accountNumber, site),
      assignedOperatorIds,
      unmatchedAssignees,
      errors: [],
      warnings: [],
    };
  });

  return { rows, columns: columns.filter((c): c is BulkJoColumn => c !== 'skip'), hadHeader, delimiter, truncated, fatal: null };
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

    for (const name of row.unmatchedAssignees) {
      row.warnings.push(`Unknown fieldman: "${name}"`);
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

export function groupBulkJoRowsByArea(rows: readonly BulkJoRow[]): BulkJoAreaGroup[] {
  const buckets = new Map<BulkJoAreaKey, BulkJoRow[]>();
  for (const key of BULK_JO_AREA_ORDER) buckets.set(key, []);
  for (const row of rows) {
    const key: BulkJoAreaKey = row.areaCode ?? 'UNASSIGNED';
    buckets.get(key)?.push(row);
  }
  const groups: BulkJoAreaGroup[] = [];
  for (const areaKey of BULK_JO_AREA_ORDER) {
    const groupRows = buckets.get(areaKey) ?? [];
    if (groupRows.length === 0) continue;
    const blockedCount = groupRows.filter((r) => r.errors.length > 0).length;
    groups.push({ areaKey, rows: groupRows, readyCount: groupRows.length - blockedCount, blockedCount });
  }
  return groups;
}

function dedupeIds(ids: readonly string[] | undefined): string[] {
  return ids ? Array.from(new Set(ids.filter(Boolean))) : [];
}

/**
 * Resolves the assigned operator IDs for a row in precedence order:
 *  1. Explicit per-row override (when present in `rowOperatorOverrides`, even if empty `[]`)
 *  2. CSV `assignee` column match (`row.assignedOperatorIds`, when non-empty)
 *  3. Area-group crew (`areaOperatorIds[row.areaCode ?? 'UNASSIGNED']`)
 */
export function resolveRowOperatorIds(
  row: Pick<BulkJoRow, 'line' | 'areaCode' | 'assignedOperatorIds'>,
  areaOperatorIds?: Partial<Record<BulkJoAreaKey, readonly string[]>>,
  rowOperatorOverrides?: Readonly<Record<number, readonly string[]>>,
): string[] {
  if (rowOperatorOverrides && Object.prototype.hasOwnProperty.call(rowOperatorOverrides, row.line)) {
    return dedupeIds(rowOperatorOverrides[row.line]);
  }
  if (row.assignedOperatorIds.length > 0) {
    return dedupeIds(row.assignedOperatorIds);
  }
  const areaKey: BulkJoAreaKey = row.areaCode ?? 'UNASSIGNED';
  return dedupeIds(areaOperatorIds?.[areaKey]);
}

export interface BulkJoInsertDefaults {
  organizationId: string;
  userId: string;
  activityType: BulkJoActivityType;
  priority: 'low' | 'medium' | 'high';
  areaCodeId: string | null;
  stationAreas?: readonly { id: string; code: string }[];
  areaOperatorIds?: Partial<Record<BulkJoAreaKey, readonly string[]>>;
  rowOperatorOverrides?: Readonly<Record<number, readonly string[]>>;
  /** ISO timestamp or null. */
  deadlineIso: string | null;
  estimatedHours: number;
  batchLabel: string;
  preparedSignatureData: string | null;
}

/** Builds the `job_orders` insert bodies for the rows that passed validation. */
export function buildBulkJoInsertRows(rows: readonly BulkJoRow[], d: BulkJoInsertDefaults): Record<string, unknown>[] {
  const batch = d.batchLabel.trim();
  const areaIdByCode = new Map<string, string>();
  for (const area of d.stationAreas ?? []) {
    const code = area.code.trim().toUpperCase();
    if (code && !areaIdByCode.has(code)) areaIdByCode.set(code, area.id);
  }

  return rows
    .filter((r) => r.errors.length === 0)
    .map((r) => {
      const matchedAreaId = r.areaCode ? (areaIdByCode.get(r.areaCode) ?? null) : null;
      const assignedOperatorIds = resolveRowOperatorIds(r, d.areaOperatorIds, d.rowOperatorOverrides);
      return {
        organization_id: d.organizationId,
        jo_number: r.joNumber,
        title: bulkJoTitle(d.activityType, r),
        activity_type: d.activityType,
        priority: d.priority,
        area_code_id: matchedAreaId ?? d.areaCodeId,
        site_or_well: r.site || null,
        block_lot: r.blockLot || null,
        account_number: r.accountNumber,
        account_name: r.accountName || null,
        contact_number: null,
        description: batch ? `Batch: ${batch}` : null,
        assigned_operator_ids: assignedOperatorIds,
        deadline: d.deadlineIso,
        estimated_hours: d.estimatedHours,
        status: 'pending' as const,
        created_by: d.userId,
        prepared_signature_data: d.preparedSignatureData,
        is_sample: false,
      };
    });
}
