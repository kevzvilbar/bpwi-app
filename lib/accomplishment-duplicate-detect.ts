/**
 * Finds accomplishment reports that duplicate each other (same person, date and shift; real and sample kept
 * apart) and suggests which copy to keep. Used by the Reports inbox so an admin can delete the extra copy.
 */

export interface DuplicateCheckRow {
  id: string;
  report_date: string;
  shift_type_id: string | null;
  submitted_by: string;
  operator_id: string | null;
  is_sample?: boolean | null;
  status: string;
  entries: readonly unknown[];
  created_at?: string | null;
}

const STATUS_RANK: Record<string, number> = { checked: 3, submitted: 2, returned: 1, draft: 0 };

function samePerson(a: DuplicateCheckRow, b: DuplicateCheckRow): boolean {
  return a.submitted_by === b.submitted_by || (a.operator_id != null && a.operator_id === b.operator_id);
}

export function areDuplicateReports(a: DuplicateCheckRow, b: DuplicateCheckRow): boolean {
  return (
    a.id !== b.id &&
    a.report_date === b.report_date &&
    (a.shift_type_id ?? null) === (b.shift_type_id ?? null) &&
    Boolean(a.is_sample) === Boolean(b.is_sample) &&
    samePerson(a, b)
  );
}

/** The other reports that duplicate this one. */
export function findDuplicateTwins<T extends DuplicateCheckRow>(report: T, all: readonly T[]): T[] {
  return all.filter((r) => areDuplicateReports(report, r));
}

/** Higher is better: checked > submitted > returned > draft, then more rows, then the earlier one. */
function keepScore(r: DuplicateCheckRow): [number, number, number] {
  const created = r.created_at ? Date.parse(r.created_at) : Number.NaN;
  return [STATUS_RANK[r.status] ?? 0, r.entries.length, Number.isNaN(created) ? 0 : -created];
}

export function pickReportToKeep<T extends DuplicateCheckRow>(group: readonly T[]): T | null {
  let best: T | null = null;
  let bestScore: [number, number, number] | null = null;
  for (const r of group) {
    const s = keepScore(r);
    if (!bestScore || s[0] > bestScore[0] || (s[0] === bestScore[0] && (s[1] > bestScore[1] || (s[1] === bestScore[1] && s[2] > bestScore[2])))) {
      best = r;
      bestScore = s;
    }
  }
  return best;
}

export interface DuplicateInfo<T extends DuplicateCheckRow> {
  twins: T[];
  keep: T;
  /** True when this report is the extra copy (the one to delete). */
  isSuggestedDelete: boolean;
}

/** Null when the report has no duplicate. */
export function duplicateInfo<T extends DuplicateCheckRow>(report: T, all: readonly T[]): DuplicateInfo<T> | null {
  const twins = findDuplicateTwins(report, all);
  if (!twins.length) return null;
  const keep = pickReportToKeep([report, ...twins]) ?? report;
  return { twins, keep, isSuggestedDelete: keep.id !== report.id };
}

/** Ids of every report that has at least one duplicate (for a tag in the list). */
export function duplicateReportIds<T extends DuplicateCheckRow>(all: readonly T[]): Set<string> {
  const byKey = new Map<string, T[]>();
  for (const r of all) {
    const key = `${r.report_date}|${r.shift_type_id ?? ''}|${r.is_sample ? 1 : 0}`;
    const g = byKey.get(key);
    if (g) g.push(r);
    else byKey.set(key, [r]);
  }
  const out = new Set<string>();
  for (const g of byKey.values()) {
    if (g.length < 2) continue;
    for (const r of g) if (g.some((o) => areDuplicateReports(r, o))) out.add(r.id);
  }
  return out;
}
