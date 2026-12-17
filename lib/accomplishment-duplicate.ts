/**
 * One accomplishment report per person, per date, per shift (migration 090).
 * The database rejects a second one with SQLSTATE P0409 and a DUPLICATE_SHIFT_REPORT message; the existing
 * report's id comes back in the error detail. These helpers recognise that error in the app and in the offline sync.
 */

export const DUPLICATE_SHIFT_REPORT_SQLSTATE = 'P0409';
export const DUPLICATE_SHIFT_REPORT_TAG = 'DUPLICATE_SHIFT_REPORT';

interface MaybeDbError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

export function isDuplicateShiftReportError(err: MaybeDbError | null | undefined): boolean {
  if (!err) return false;
  return err.code === DUPLICATE_SHIFT_REPORT_SQLSTATE || (err.message ?? '').includes(DUPLICATE_SHIFT_REPORT_TAG);
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** The id of the report that blocked the insert, when the database reported it. */
export function duplicateShiftReportId(err: MaybeDbError | null | undefined): string | null {
  return err?.details?.match(UUID_RE)?.[0] ?? null;
}

/** A draft or returned report can still be edited, so a queued copy is merged into it; anything else is kept as is. */
export function isEditableReportStatus(status: string | null | undefined): boolean {
  return status === 'draft' || status === 'returned';
}

export function duplicateShiftReportMessage(status: string | null | undefined): string {
  const state =
    status === 'checked'
      ? 'already checked by your head'
      : status === 'submitted'
        ? 'already sent to your head'
        : status === 'returned'
          ? 'returned to you for changes'
          : 'saved as a draft';
  return `You already have a report for this date and shift (${state}). It is open now so you can ${
    isEditableReportStatus(status) ? 'update and resend it' : 'review it'
  }; no second report was created.`;
}
