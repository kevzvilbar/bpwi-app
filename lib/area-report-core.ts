/**
 * Area Report building blocks: the seven report areas, which area a record belongs to, and
 * Monday-to-Sunday / calendar-month periods. See `area-report.ts` for the roll-up itself.
 *
 * Intentionally uses zero `@/` imports so Node's native test runner executes it directly.
 */

import { matchAccountServiceArea, resolveSiteMetadata } from './site-topology.ts';
import type { RealServiceAreaCode, SiteCatalogEntry } from './site-topology.ts';

// ---------------------------------------------------------------------------
// Areas
// ---------------------------------------------------------------------------

export type ReportAreaId = 'PAVIA' | 'WAKEBOARD' | RealServiceAreaCode;
export type ReportAreaKey = ReportAreaId | 'UNASSIGNED';
export type ReportAreaKind = 'plant' | 'service';

export interface ReportAreaDef {
  id: ReportAreaId;
  label: string;
  kind: ReportAreaKind;
}

export const REPORT_AREAS: readonly ReportAreaDef[] = [
  { id: 'PAVIA', label: 'Pavia Plant', kind: 'plant' },
  { id: 'WAKEBOARD', label: 'Wakeboard Plant', kind: 'plant' },
  { id: 'BAR', label: 'BAR', kind: 'service' },
  { id: 'PRR', label: 'PRR', kind: 'service' },
  { id: 'PR2', label: 'PR2', kind: 'service' },
  { id: 'DHP', label: 'DHP', kind: 'service' },
  { id: 'LEG', label: 'LEG', kind: 'service' },
];

export const AREA_BY_ID = new Map(REPORT_AREAS.map((a) => [a.id, a]));

export function reportAreaLabel(key: ReportAreaKey): string {
  return key === 'UNASSIGNED' ? 'Unassigned' : (AREA_BY_ID.get(key)?.label ?? key);
}

export function normName(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Area for a site / well name, or null when the name says nothing about the area. */
export function resolveAreaFromSite(
  site: string | null | undefined,
  catalog?: readonly SiteCatalogEntry[],
): ReportAreaId | null {
  const n = normName(site);
  if (!n) return null;
  const saved = catalog?.find((c) => normName(c.name) === n);
  const meta = resolveSiteMetadata(saved ?? { name: n });
  if (meta.areaCode) return meta.areaCode;
  if (n.includes('pavia plant') || meta.inventorySiteName === 'Pavia Plant') return 'PAVIA';
  if (n.startsWith('wakeboard') || meta.inventorySiteName === 'Wakeboard Plant') return 'WAKEBOARD';
  return null;
}

/** Area for a customer account number from its 3-character prefix. */
export function resolveAreaFromAccount(account: string | null | undefined): RealServiceAreaCode | null {
  if (!account) return null;
  return matchAccountServiceArea(String(account))?.code ?? null;
}

/** All matching areas (site names first, then account prefix), or ['UNASSIGNED']. */
export function resolveRecordAreas(
  input: { sites?: ReadonlyArray<string | null | undefined>; account?: string | null },
  catalog?: readonly SiteCatalogEntry[],
): ReportAreaKey[] {
  const out: ReportAreaId[] = [];
  const seen = new Set<ReportAreaId>();
  for (const s of input.sites ?? []) {
    const hit = resolveAreaFromSite(s, catalog);
    if (hit && !seen.has(hit)) {
      seen.add(hit);
      out.push(hit);
    }
  }
  if (out.length > 0) return out;
  const fromAcct = resolveAreaFromAccount(input.account);
  return fromAcct ? [fromAcct] : ['UNASSIGNED'];
}

/** Site first, then account prefix, else UNASSIGNED. */
export function resolveRecordArea(
  input: { sites?: ReadonlyArray<string | null | undefined>; account?: string | null },
  catalog?: readonly SiteCatalogEntry[],
): ReportAreaKey {
  return resolveRecordAreas(input, catalog)[0];
}

// ---------------------------------------------------------------------------
// Periods (dates are YYYY-MM-DD; weeks run Monday to Sunday)
// ---------------------------------------------------------------------------

export type PeriodKind = 'week' | 'month' | 'custom';

export interface ReportPeriod {
  kind: PeriodKind;
  /** First day, inclusive. */
  start: string;
  /** Last day, inclusive. */
  end: string;
  label: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseYmd(ymd: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) throw new Error(`Invalid date: ${ymd}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

function toYmd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(ymd: string, days: number): string {
  const d = parseYmd(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return toYmd(d);
}

function shortDate(ymd: string, withYear: boolean): string {
  const d = parseYmd(ymd);
  const base = `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return withYear ? `${base}, ${d.getUTCFullYear()}` : base;
}

/** Inclusive custom date range (swaps reversed endpoints cleanly). */
export function resolveCustomPeriod(fromRaw: string, toRaw: string): ReportPeriod {
  const a = toYmd(parseYmd(fromRaw));
  const b = toYmd(parseYmd(toRaw));
  const [start, end] = a <= b ? [a, b] : [b, a];
  const sameDay = start === end;
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return {
    kind: 'custom',
    start,
    end,
    label: sameDay ? shortDate(start, true) : `${shortDate(start, !sameYear)} – ${shortDate(end, true)}`,
  };
}

/** The Monday-to-Sunday week, or calendar month, that contains `anchor`. */
export function resolvePeriod(kind: 'week' | 'month', anchor: string): ReportPeriod {
  const a = parseYmd(anchor);
  if (kind === 'week') {
    const dow = (a.getUTCDay() + 6) % 7; // Monday = 0
    const start = addDays(anchor, -dow);
    const end = addDays(start, 6);
    const sameYear = start.slice(0, 4) === end.slice(0, 4);
    return {
      kind,
      start,
      end,
      label: `${shortDate(start, !sameYear)} – ${shortDate(end, true)}`,
    };
  }
  const start = toYmd(new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)));
  const end = toYmd(new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0)));
  return { kind, start, end, label: `${MONTHS[a.getUTCMonth()]} ${a.getUTCFullYear()}` };
}

export function previousPeriod(p: ReportPeriod): ReportPeriod {
  if (p.kind === 'custom') {
    const days = periodDays(p);
    return resolveCustomPeriod(addDays(p.start, -days), addDays(p.start, -1));
  }
  return resolvePeriod(p.kind, addDays(p.start, -1));
}

export function nextPeriod(p: ReportPeriod): ReportPeriod {
  if (p.kind === 'custom') {
    const days = periodDays(p);
    return resolveCustomPeriod(addDays(p.end, 1), addDays(p.end, days));
  }
  return resolvePeriod(p.kind, addDays(p.end, 1));
}

export function periodDays(p: ReportPeriod): number {
  return Math.round((parseYmd(p.end).getTime() - parseYmd(p.start).getTime()) / 86_400_000) + 1;
}

export function inPeriod(ymd: string | null | undefined, p: ReportPeriod): boolean {
  if (!ymd) return false;
  const d = ymd.slice(0, 10);
  return d >= p.start && d <= p.end;
}

/** Calendar date in Manila (UTC+8) for a timestamp; plain dates are returned unchanged. */
export function manilaDate(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const t = Date.parse(value);
  if (Number.isNaN(t)) return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
  return new Date(t + 8 * 3_600_000).toISOString().slice(0, 10);
}

export interface MetricChange {
  current: number;
  previous: number;
  delta: number;
  /** Whole percent vs previous, null when previous was 0. */
  pct: number | null;
}

export function change(current: number, previous: number): MetricChange {
  const delta = Math.round((current - previous) * 1000) / 1000;
  return {
    current,
    previous,
    delta,
    pct: previous === 0 ? null : Math.round(((current - previous) / previous) * 100),
  };
}

