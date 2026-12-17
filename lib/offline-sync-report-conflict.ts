import type { SupabaseClient } from '@supabase/supabase-js';
import {
  duplicateShiftReportId,
  isDuplicateShiftReportError,
  isEditableReportStatus,
} from './accomplishment-duplicate.ts';

type Row = Record<string, unknown>;
type DbError = { code?: string; message: string; details?: string | null };

/**
 * A queued accomplishment report could not be inserted. Settles the two conflicts that retrying can never fix, so
 * the item does not stay queued forever; any other error is rethrown and the item stays queued.
 *
 *  - 23505: the client-generated id already exists, i.e. a retry after a lost response. The saved row is returned.
 *  - duplicate shift report (migration 090): the person already has a report for that date + shift. A draft or
 *    returned report is updated with the queued content; one already sent or checked is kept and the queued copy
 *    is dropped.
 */
export async function resolveReportInsertConflict(
  sb: SupabaseClient,
  err: DbError,
  body: Row,
  ctx: {
    cols: string;
    update: (id: string, patch: Row) => Promise<Row>;
  },
): Promise<Row> {
  const isDup = isDuplicateShiftReportError(err);
  const targetId = isDup ? duplicateShiftReportId(err) : err.code === '23505' ? String(body.id ?? '') : null;
  if (!targetId) throw new Error(err.message);

  const found = await sb.from('accomplishment_reports').select(ctx.cols).eq('id', targetId).maybeSingle();
  if (found.error || !found.data) throw new Error(err.message);
  const existingData: unknown = found.data;
  const existing = existingData as Row;
  if (!isDup || !isEditableReportStatus(String(existing.status ?? ''))) return existing;

  const { id: _dropId, ...patch } = body;
  return ctx.update(targetId, patch);
}
