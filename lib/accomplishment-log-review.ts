import { activityToAccomplishmentEntry, entrySnapshotKey, type AccomplishmentEntry } from './accomplishment-form.ts';
import type { DailyActivityRow } from './activities/types.ts';

/**
 * How an accomplishment report relates to the activity logs it was built from.
 *
 * A report row points at its log through `source_activity_id`. Meter rows (`pavia-meter-…`), manual rows and
 * anything that is not a UUID have no log behind them and are never checked. Sample logs are ignored, like
 * everywhere else. The database enforces the same rules in migration 096; this module lets the screen show them
 * before the person presses a button.
 */

export type LinkedLog = Pick<DailyActivityRow, 'id' | 'status' | 'activity_type' | 'activity_date'> & {
  review_note?: string | null;
  is_sample?: boolean | null;
};

/** A log's review state as the report shows it. */
export type LogReviewState = 'verified' | 'awaiting' | 'flagged' | 'draft';

export type LogBlocker = { id: string; label: string; state: LogReviewState };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function linkedLogIds(entries: readonly AccomplishmentEntry[]): string[] {
  const ids = new Set<string>();
  for (const e of entries) {
    if (e.source_activity_id && UUID_RE.test(e.source_activity_id)) ids.add(e.source_activity_id);
  }
  return Array.from(ids);
}

export function logReviewState(status: DailyActivityRow['status']): LogReviewState {
  if (status === 'verified') return 'verified';
  if (status === 'flagged') return 'flagged';
  if (status === 'draft') return 'draft';
  return 'awaiting';
}

export const LOG_REVIEW_STATE_LABEL: Record<LogReviewState, string> = {
  verified: 'Verified',
  awaiting: 'Awaiting review',
  flagged: 'Flagged',
  draft: 'Draft log',
};

/** Review state per report row id (entry.id), for the rows that have a visible, non-sample log. */
export function entryLogStates(
  entries: readonly AccomplishmentEntry[],
  logs: ReadonlyMap<string, LinkedLog>,
): Map<string, LogReviewState> {
  const out = new Map<string, LogReviewState>();
  for (const e of entries) {
    const log = e.source_activity_id ? logs.get(e.source_activity_id) : undefined;
    if (log && !log.is_sample) out.set(e.id, logReviewState(log.status));
  }
  return out;
}

/**
 * Logs that stop the report from moving on.
 * - `submit`: a flagged log (the head already said it is wrong).
 * - `approve`: any log that is not verified yet (flagged, awaiting review or draft).
 */
export function reportLogBlockers(
  entries: readonly AccomplishmentEntry[],
  logs: ReadonlyMap<string, LinkedLog>,
  mode: 'submit' | 'approve',
): LogBlocker[] {
  const out: LogBlocker[] = [];
  for (const id of linkedLogIds(entries)) {
    const log = logs.get(id);
    if (!log || log.is_sample) continue;
    const state = logReviewState(log.status);
    if (mode === 'submit' ? state !== 'flagged' : state === 'verified') continue;
    out.push({ id, state, label: `${log.activity_type.replace(/_/g, ' ')} on ${log.activity_date}` });
  }
  return out;
}

/** One sentence for the disabled button / error message; null when nothing blocks. */
export function describeLogBlockers(blockers: readonly LogBlocker[], mode: 'submit' | 'approve'): string | null {
  if (!blockers.length) return null;
  const shown = blockers.slice(0, 3).map((b) => `${b.label} (${LOG_REVIEW_STATE_LABEL[b.state].toLowerCase()})`);
  const more = blockers.length > 3 ? ` and ${blockers.length - 3} more` : '';
  const n = blockers.length;
  return mode === 'submit'
    ? `Correct the ${n} flagged log${n === 1 ? '' : 's'} before sending: ${shown.join('; ')}${more}.`
    : `${n} log${n === 1 ? ' is' : 's are'} not verified yet: ${shown.join('; ')}${more}. Review ${n === 1 ? 'it' : 'them'} before approving.`;
}

export type RefreshResult = {
  entries: AccomplishmentEntry[];
  /** Rows replaced with the corrected log's text. */
  refreshed: number;
  /** Rows whose log changed but that were kept because they were edited by hand (or predate row snapshots). */
  keptEdited: number;
};

/**
 * Brings report rows up to date with their logs. A row is replaced only when it is untouched (still equal to its
 * stored snapshot) and the log now produces something different; a hand-edited row is kept. The row keeps its id
 * and position. Rows without a matching log (meters, manual rows, deleted or hidden logs) are left alone.
 */
export function refreshEntriesFromLogs(
  existing: readonly AccomplishmentEntry[],
  logs: readonly DailyActivityRow[],
  areaCodeById: ReadonlyMap<string, string>,
): RefreshResult {
  const byId = new Map(logs.map((l) => [l.id, l]));
  let refreshed = 0;
  let keptEdited = 0;
  const entries = existing.map((e) => {
    const log = e.source_activity_id ? byId.get(e.source_activity_id) : undefined;
    if (!log) return e;
    const fresh = activityToAccomplishmentEntry(log, log.area_code_id ? areaCodeById.get(log.area_code_id) : undefined);
    const freshKey = entrySnapshotKey(fresh);
    if (freshKey === entrySnapshotKey(e)) {
      return e.source_snapshot === freshKey ? e : { ...e, source_snapshot: freshKey };
    }
    if (e.source_snapshot && e.source_snapshot === entrySnapshotKey(e)) {
      refreshed += 1;
      return { ...fresh, id: e.id };
    }
    keptEdited += 1;
    return e;
  });
  return { entries, refreshed, keptEdited };
}

/** The message shown after a refresh, or null when nothing changed. */
export function describeRefresh(r: Pick<RefreshResult, 'refreshed' | 'keptEdited'>): string | null {
  const parts: string[] = [];
  if (r.refreshed) parts.push(`Updated ${r.refreshed} row${r.refreshed === 1 ? '' : 's'} from corrected logs.`);
  if (r.keptEdited) {
    parts.push(
      `${r.keptEdited} row${r.keptEdited === 1 ? ' differs' : 's differ'} from the corrected log but ${r.keptEdited === 1 ? 'was' : 'were'} kept because you edited ${r.keptEdited === 1 ? 'it' : 'them'}. Use "Load Logged Activities" to take the log's version.`,
    );
  }
  return parts.length ? parts.join(' ') : null;
}
