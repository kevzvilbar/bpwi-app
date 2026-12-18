import { resolveActivityTypeFromPm } from './activity-types.ts';
import { daysBetween, siteMatchesPmLocation, type PmMatchActivity } from './pm-activity-match.ts';

/** How far from a PM's scheduled day a log may be and still be offered for a manual link. */
export const PM_MANUAL_LINK_WINDOW_DAYS = 21;
export const PM_MANUAL_LINK_MAX_CANDIDATES = 30;

export interface PmLinkTask {
  id?: string;
  activity_type: string;
  title: string;
  locations: string[];
  scheduled_date: string;
  status: string;
}

export interface PmLinkLog extends PmMatchActivity {
  lead_operator_id?: string | null;
  crew_operator_ids?: string[] | null;
}

export interface PmLinkCandidate<L extends PmLinkLog = PmLinkLog> {
  log: L;
  /** Days from the PM's scheduled day to the log: negative when the log is earlier. */
  offsetDays: number;
  /** The log's site is the PM's location (or part of it). */
  siteMatch: boolean;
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
      siteMatch: task.locations.some((loc) => siteMatchesPmLocation(loc, log.site_or_well)),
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
  if (l.pm_task_id && l.pm_task_id !== task.id) return 'already linked to another PM';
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
        task.locations.some((loc) => siteMatchesPmLocation(loc, l.site_or_well)),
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
