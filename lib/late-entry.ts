/** When a log was done versus when it was entered. The database enforces the same limit (migration 104). */
export const LATE_ENTRY_DAYS = 3;
const FUTURE_SLACK_MS = 5 * 60 * 1000;
const LOGGED_LATE_MS = 12 * 60 * 60 * 1000;

const dayNumber = (ymd: string) => Math.round(Date.parse(`${ymd}T00:00:00Z`) / 86400000);

/** Why a new log for `logDate` cannot be entered by this role, or null when it can. */
export function lateEntryError(logDate: string, today: string, role: string | null | undefined): string | null {
  if (logDate > today) return 'The date cannot be in the future.';
  if (role !== 'admin' && dayNumber(today) - dayNumber(logDate) > LATE_ENTRY_DAYS) {
    return `Only an admin can enter logs more than ${LATE_ENTRY_DAYS} days old.`;
  }
  return null;
}

/** Why a shutdown or restoration time is unusable, or null when it is fine. */
export function eventTimeError(iso: string | null, now = Date.now()): string | null {
  if (!iso || !Number.isFinite(Date.parse(iso))) return 'Enter the time it happened.';
  if (Date.parse(iso) > now + FUTURE_SLACK_MS) return 'That time is in the future. If it happened last night, choose yesterday’s date.';
  return null;
}

/** True when a real log reached the system more than 12 hours after the work time it records. */
export function isLoggedLate(act: { completed_at: string | null; created_at: string; is_sample?: boolean }): boolean {
  if (act.is_sample || !act.completed_at) return false;
  return Date.parse(act.created_at) - Date.parse(act.completed_at) > LOGGED_LATE_MS;
}
