import { isoDayDiff } from './meters-and-rates.ts';
import type { PaviaAssetHealth } from './types.ts';

/** Plant rule: an MMF must be backwashed at least every day. */
export const MMF_BACKWASH_MAX_DAYS = 1;
/** Plant rule: a bag filter housing must be changed at least every 5 days. */
export const BAG_FILTER_MAX_DAYS = 5;

// Same keys as the pavia_shift_history() RPC (migration 095).
const BACKWASH_TASK = 'backwash';
const BAG_FILTER_TASK = 'bag_filter_replacement';

export type DueState = 'ok' | 'due' | 'overdue' | 'never';
export interface DueInfo {
  state: DueState;
  /** Whole days since the last log, never negative. Null when nothing was ever logged. */
  days: number | null;
  /** Days past the allowed interval (0 unless overdue). */
  overdueBy: number;
}

/**
 * `ok` = inside the interval, `due` = today is the last allowed day, `overdue` = past it,
 * `never` = no valid log at all.
 */
export function classifyDue(lastDate: string | null | undefined, today: string, maxDays: number): DueInfo {
  const raw = lastDate ? isoDayDiff(lastDate, today) : null;
  if (raw === null) return { state: 'never', days: null, overdueBy: 0 };
  const days = Math.max(0, raw);
  if (days > maxDays) return { state: 'overdue', days, overdueBy: days - maxDays };
  return { state: days === maxDays ? 'due' : 'ok', days, overdueBy: 0 };
}

export interface ShiftHistoryRowLike {
  task: string;
  unit_name: string;
  log_date: string;
}

function latestByUnit(rows: readonly ShiftHistoryRowLike[], task: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) {
    if (r.task !== task || !r.unit_name) continue;
    const prev = out.get(r.unit_name);
    if (!prev || r.log_date > prev) out.set(r.unit_name, r.log_date);
  }
  return out;
}

const later = (a: string | null | undefined, b: string | null | undefined) =>
  a && b ? (a >= b ? a : b) : (a ?? b ?? null);

/**
 * The health board only sees the selected period, so an MMF or housing with no log in it reads
 * "None in period". This adds the last-ever date from shift history without touching period figures.
 */
export function mergeLastEverDates(health: PaviaAssetHealth, rows: readonly ShiftHistoryRowLike[] | null | undefined): PaviaAssetHealth {
  if (!rows || rows.length === 0) return health;
  const bw = latestByUnit(rows, BACKWASH_TASK);
  const bf = latestByUnit(rows, BAG_FILTER_TASK);
  return {
    ...health,
    mmfUnits: health.mmfUnits.map((u) => ({ ...u, lastEverDate: later(u.lastBackwashDate, bw.get(u.unitName)) })),
    bfHousings: health.bfHousings.map((h) => ({ ...h, lastEverDate: later(h.lastChangedDate, bf.get(h.housing)) })),
  };
}
