import { resolveActivityTypeFromPm } from './activity-types.ts';
import { daysBetween, siteMatchesPmLocation, type PmMatchActivity } from './pm-activity-match.ts';

/** How far from a PM's scheduled day a log may be and still be offered for a manual link. */
export const PM_MANUAL_LINK_WINDOW_DAYS = 21;
export const PM_MANUAL_LINK_MAX_CANDIDATES = 30;
/** A log may be moved off a completed PM only when that PM is scheduled more than this many days after the log. */
const PM_MOVE_FROM_DONE_AFTER_DAYS = 1;

export interface PmLinkTask {
  id?: string;
  activity_type: string;
  title: string;
  locations: string[];
  locationIds?: readonly string[];
  scheduled_date: string;
  status: string;
}

/** The PM a log is currently linked to, when that is a different PM from the one being linked. */
export interface PmLinkedElsewhere {
  id: string;
  scheduled_date: string;
  status: string;
  completed_at?: string | null;
}

export interface PmLinkLog extends PmMatchActivity {
  lead_operator_id?: string | null;
  crew_operator_ids?: string[] | null;
  linkedPm?: PmLinkedElsewhere | null;
}

export interface PmLinkCandidate<L extends PmLinkLog = PmLinkLog> {
  log: L;
  /** Days from the PM's scheduled day to the log: negative when the log is earlier. */
  offsetDays: number;
  /** The log's site is the PM's location (or part of it). */
  siteMatch: boolean;
  verifiedSite?: boolean;
  /** Set when choosing this log moves it off another PM (e.g. a log made on the 17th that was linked to the 24th). */
  movesFrom: PmLinkedElsewhere | null;
}

function sameSite(task: PmLinkTask, log: PmLinkLog) {
  if (log.location_id && task.locationIds?.length) return task.locationIds.includes(log.location_id);
  return task.locations.some(loc => siteMatchesPmLocation(loc, log.site_or_well));
}

type PmActivityTypes = Array<{ code: string; label: string; short_label?: string }>;

/**
 * Real, sent logs that could be the work a still-planned PM task stands for, best first: same site, then closest
 * to the scheduled day. A log must have the PM's activity type, be a submitted/verified non-sample log and not be
 * linked to another PM yet. This is for a person to choose from; nothing is linked automatically.
 */
export function rankPmLinkCandidates<L extends PmLinkLog>(
  task: PmLinkTask,
  logs: readonly L[],
  pmActivityTypes?: PmActivityTypes,
): PmLinkCandidate<L>[] {
  if (task.status !== 'planned') return [];
  return logs
    .filter((l) => skipReason(task, l, pmActivityTypes) === null)
    .map((log) => ({
      log,
      offsetDays: daysBetween(task.scheduled_date, log.activity_date),
      siteMatch: sameSite(task, log),
      verifiedSite: !!log.location_id && !!task.locationIds?.includes(log.location_id),
      movesFrom: log.pm_task_id && log.pm_task_id !== task.id ? (log.linkedPm ?? null) : null,
    }))
    .sort(
      (a, b) =>
        Number(b.siteMatch) - Number(a.siteMatch) ||
        Math.abs(a.offsetDays) - Math.abs(b.offsetDays) ||
        b.log.activity_date.localeCompare(a.log.activity_date) ||
        a.log.id.localeCompare(b.log.id),
    )
    .slice(0, PM_MANUAL_LINK_MAX_CANDIDATES);
}

/** Why a log of the PM's type cannot be offered, or null when it can. A log already linked to this very PM can. */
function skipReason(task: PmLinkTask, l: PmLinkLog, pmActivityTypes?: PmActivityTypes): string | null {
  if (l.activity_type !== resolveActivityTypeFromPm(task, pmActivityTypes)) return 'a different activity type';
  if (Math.abs(daysBetween(task.scheduled_date, l.activity_date)) > PM_MANUAL_LINK_WINDOW_DAYS) return 'too far from the scheduled day';
  if (l.is_sample) return 'a sample log';
  if (l.status !== 'submitted' && l.status !== 'verified') return `not sent yet (status: ${l.status ?? 'unknown'})`;
  if (l.pm_task_id && l.pm_task_id !== task.id) {
    const other = l.linkedPm;
    if (!other || other.id !== l.pm_task_id) return 'already linked to another PM';
    // Safe to move: the other PM is still planned, or it was completed by this log from a different day (wrong-day link).
    if (other.status === 'planned') return null;
    if (other.status === 'done' && daysBetween(l.activity_date, other.scheduled_date) > PM_MOVE_FROM_DONE_AFTER_DAYS) return null;
    return `already completed the PM of ${other.scheduled_date}`;
  }
  return null;
}

export interface PmSkippedLog<L extends PmLinkLog = PmLinkLog> {
  log: L;
  reason: string;
}

/** Logs close to the PM (same site, within 3 days) that are not offered, with the reason, so "nothing found" can be explained. */
export function explainSkippedPmLogs<L extends PmLinkLog>(
  task: PmLinkTask,
  logs: readonly L[],
  pmActivityTypes?: PmActivityTypes,
): PmSkippedLog<L>[] {
  return logs
    .filter(
      (l) =>
        Math.abs(daysBetween(task.scheduled_date, l.activity_date)) <= 3 &&
        sameSite(task, l),
    )
    .flatMap((log) => {
      const reason = skipReason(task, log, pmActivityTypes);
      return reason ? [{ log, reason }] : [];
    })
    .slice(0, 10);
}

/** "same day", "3 days later", "1 day earlier". */
export function describeOffset(offsetDays: number): string {
  if (offsetDays === 0) return 'same day';
  const n = Math.abs(offsetDays);
  return `${n} day${n === 1 ? '' : 's'} ${offsetDays > 0 ? 'later' : 'earlier'}`;
}
