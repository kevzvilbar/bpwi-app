import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ACCOMPLISHMENT_REPORT_COLUMNS,
  ACCOMPLISHMENT_REPORT_COLUMNS_058,
  buildOwnActivityOrFilter,
  DAILY_ACTIVITY_LINKED_LOG_COLUMNS,
  DAILY_ACTIVITY_REPORT_COLUMNS,
  fetchPaviaReadingsForReport,
} from '@/lib/query-columns';
import type { DailyActivityRow } from '@/lib/activity-types';
import type {
  AccomplishmentReportRow,
  PaviaDailyReadingForReport,
} from '@/lib/accomplishment-form';
import {
  buildAdjacentShiftWindows,
  buildShiftReportWindow,
  collectClaimedSourceIds,
  filterActivitiesForShiftWindow,
  filterPaviaReadingsForShiftWindow,
  type OperatorShiftAssignmentInput,
} from '@/lib/accomplishment-shift-window';
import { addIsoDays } from '@/lib/date';
import { isMissingSignatureSchemaError, stripSignatureColumns } from '@/lib/signature-utils';
import {
  duplicateShiftReportId,
  duplicateShiftReportMessage,
  isDuplicateShiftReportError,
} from '@/lib/accomplishment-duplicate';
import type { ShiftOption } from './accomplishment-types';

export async function ensureAssignmentsAroundDate(
  sb: SupabaseClient,
  opts: {
    orgId: string;
    operatorId: string | null;
    targetDate: string;
    cache: Map<string, OperatorShiftAssignmentInput>;
  },
): Promise<OperatorShiftAssignmentInput[]> {
  const { orgId, operatorId, targetDate, cache } = opts;
  const needed = [addIsoDays(targetDate, -1), targetDate, addIsoDays(targetDate, 1)];
  const missing = needed.filter((d) => !cache.has(d));
  if (missing.length > 0 && operatorId) {
    try {
      const { data, error } = await sb
        .from('schedule_assignments')
        .select('operator_id, schedule_date, shift_type_id')
        .eq('organization_id', orgId)
        .eq('operator_id', operatorId)
        .in('schedule_date', missing);
      if (!error && Array.isArray(data)) {
        for (const d of missing) {
          if (!cache.has(d)) {
            cache.set(d, { operator_id: operatorId, schedule_date: d, shift_type_id: null });
          }
        }
        for (const row of data as OperatorShiftAssignmentInput[]) {
          cache.set(row.schedule_date, row);
        }
      }
    } catch {
      // Ignore assignment lookup failures and rely on explicit shift dropdown selection.
    }
  }
  return Array.from(cache.values());
}

export async function fetchScopedSourcesForWindow(
  sb: SupabaseClient,
  opts: {
    orgId: string;
    userId: string;
    operatorId: string | null;
    targetDate: string;
    targetShiftId: string;
    excludeReportId: string | null;
    assignments: readonly OperatorShiftAssignmentInput[];
    reports: readonly AccomplishmentReportRow[];
    shiftsById: Map<string, ShiftOption>;
  },
): Promise<{
  activities: DailyActivityRow[];
  paviaReadings: PaviaDailyReadingForReport[];
  warnings: string[];
  hadFatalActivityError: boolean;
}> {
  const targetShift = opts.targetShiftId ? opts.shiftsById.get(opts.targetShiftId) ?? null : null;
  const win = buildShiftReportWindow(opts.targetDate, targetShift);
  const ownFilter = buildOwnActivityOrFilter(opts.userId, opts.operatorId);

  let q = sb
    .from('daily_activities')
    .select(DAILY_ACTIVITY_REPORT_COLUMNS)
    .eq('organization_id', opts.orgId)
    .eq('is_sample', false);
  q =
    win.queryDates.length === 1
      ? q.eq('activity_date', win.queryDates[0])
      : q.in('activity_date', win.queryDates);
  q = q.order('started_at', { ascending: true });
  if (ownFilter) q = q.or(ownFilter);

  const [{ data, error }, paviaRes] = await Promise.all([
    q,
    fetchPaviaReadingsForReport<PaviaDailyReadingForReport>(sb, {
      orgId: opts.orgId,
      readingDate: opts.targetDate,
      readingDates: win.queryDates,
      operatorId: opts.operatorId,
      userId: opts.userId,
      matchBy: 'own',
    }),
  ]);

  const claimedSourceIds = collectClaimedSourceIds({
    reports: opts.reports,
    excludeReportId: opts.excludeReportId,
    userId: opts.userId,
    operatorId: opts.operatorId,
  });
  const adjacentWindows = buildAdjacentShiftWindows({
    reportDate: opts.targetDate,
    targetShiftId: opts.targetShiftId || null,
    assignments: opts.assignments,
    shiftsById: opts.shiftsById,
  });

  const rawMine =
    !error && data
      ? (data as DailyActivityRow[]).filter(
          (a) =>
            a.logged_by === opts.userId ||
            (opts.operatorId && (a.lead_operator_id === opts.operatorId || a.crew_operator_ids?.includes(opts.operatorId))),
        )
      : [];
  const scopedActs = filterActivitiesForShiftWindow({
    activities: rawMine,
    window: win,
    claimedSourceIds,
    adjacentWindows,
  });
  const scopedPavia = filterPaviaReadingsForShiftWindow({
    readings: paviaRes.data,
    window: win,
    claimedSourceIds,
    adjacentWindows,
  });

  const warnings = [
    error ? `Activities: ${error.message}` : null,
    paviaRes.error ? `Pavia Plant readings: ${paviaRes.error}` : null,
  ].filter((x): x is string => Boolean(x));

  return {
    activities: scopedActs,
    paviaReadings: scopedPavia,
    warnings,
    hadFatalActivityError: Boolean(error),
  };
}

export async function persistAccomplishmentReport(
  sb: SupabaseClient,
  opts: {
    editingId: string | null;
    newReportId: string | null;
    payload: Record<string, unknown>;
  },
): Promise<{
  data: AccomplishmentReportRow | null;
  errorMessage: string | null;
  /** Set when the database refused a second report for the same date + shift: the report that already exists. */
  duplicateOf?: AccomplishmentReportRow | null;
}> {
  const { editingId, newReportId, payload } = opts;

  const savePayloadOnce = (pl: Record<string, unknown>, cols: string) =>
    editingId
      ? sb.from('accomplishment_reports').update(pl).eq('id', editingId).select(cols).single()
      : sb
          .from('accomplishment_reports')
          .insert({ ...pl, id: newReportId as string })
          .select(cols)
          .single();

  let res = await savePayloadOnce(payload, ACCOMPLISHMENT_REPORT_COLUMNS_058);
  if (res.error && isMissingSignatureSchemaError(res.error)) {
    res = await savePayloadOnce(stripSignatureColumns(payload), ACCOMPLISHMENT_REPORT_COLUMNS);
  }
  if (!editingId && res.error?.code === '23505') {
    res = await sb
      .from('accomplishment_reports')
      .update(payload)
      .eq('id', newReportId as string)
      .select(ACCOMPLISHMENT_REPORT_COLUMNS_058)
      .single();
    if (res.error && isMissingSignatureSchemaError(res.error)) {
      res = await sb
        .from('accomplishment_reports')
        .update(stripSignatureColumns(payload))
        .eq('id', newReportId as string)
        .select(ACCOMPLISHMENT_REPORT_COLUMNS)
        .single();
    }
  }

  if (res.error && isDuplicateShiftReportError(res.error)) {
    const dupId = duplicateShiftReportId(res.error);
    let existing: AccomplishmentReportRow | null = null;
    if (dupId) {
      const found = await sb
        .from('accomplishment_reports')
        .select(ACCOMPLISHMENT_REPORT_COLUMNS_058)
        .eq('id', dupId)
        .maybeSingle();
      existing = found.error ? null : ((found.data as unknown as AccomplishmentReportRow | null) ?? null);
    }
    return { data: null, errorMessage: duplicateShiftReportMessage(existing?.status), duplicateOf: existing };
  }

  if (res.error || !res.data) {
    return { data: null, errorMessage: res.error?.message ?? 'Failed to save report.' };
  }
  const savedRow: unknown = res.data;
  return { data: savedRow as AccomplishmentReportRow, errorMessage: null };
}

export async function persistAccomplishmentReview(
  sb: SupabaseClient,
  opts: {
    reportId: string;
    nextStatus: 'checked' | 'returned';
    userId: string;
    userName: string;
    userJobTitle: string | null;
    profileSig: string | null;
    headRemarksInput: string;
  },
): Promise<{ data: AccomplishmentReportRow | null; errorMessage: string | null }> {
  const patch =
    opts.nextStatus === 'checked'
      ? {
          status: 'checked' as const,
          checked_by: opts.userId,
          checked_by_name: opts.userName,
          checked_by_title: opts.userJobTitle || 'Project Head/Technical Head',
          checked_signature_data: opts.profileSig ?? null,
          checked_at: new Date().toISOString(),
          head_remarks: opts.headRemarksInput.trim() || null,
        }
      : {
          status: 'returned' as const,
          checked_signature_data: null,
          head_remarks: opts.headRemarksInput.trim() || 'Please review and update entries.',
        };

  let res: { data: unknown; error: { message: string; code?: string } | null } = await sb
    .from('accomplishment_reports')
    .update(patch)
    .eq('id', opts.reportId)
    .select(ACCOMPLISHMENT_REPORT_COLUMNS_058)
    .single();

  if (res.error && isMissingSignatureSchemaError(res.error)) {
    res = await sb
      .from('accomplishment_reports')
      .update(stripSignatureColumns(patch))
      .eq('id', opts.reportId)
      .select(ACCOMPLISHMENT_REPORT_COLUMNS)
      .single();
  }

  if (res.error || !res.data) {
    return { data: null, errorMessage: res.error?.message ?? 'Failed to update report.' };
  }
  return { data: res.data as AccomplishmentReportRow, errorMessage: null };
}

export async function fetchMissingReportSignatures(
  sb: SupabaseClient,
  ids: string[],
): Promise<Record<string, { prepared: string | null; checked: string | null }> | null> {
  const { data, error } = await sb
    .from('accomplishment_reports')
    .select('id, prepared_signature_data, checked_signature_data')
    .in('id', ids);

  if (error && isMissingSignatureSchemaError(error)) {
    const fallback: Record<string, { prepared: string | null; checked: string | null }> = {};
    for (const id of ids) fallback[id] = { prepared: null, checked: null };
    return fallback;
  }
  if (!error && Array.isArray(data)) {
    // Seed every requested id: a report the query returns no row for (deleted, or hidden by RLS) must still
    // count as "looked up", otherwise the caller's effect keeps refetching it forever.
    const map: Record<string, { prepared: string | null; checked: string | null }> = {};
    for (const id of ids) map[id] = { prepared: null, checked: null };
    for (const row of data as Array<{ id: string; prepared_signature_data?: string | null; checked_signature_data?: string | null }>) {
      map[row.id] = {
        prepared: row.prepared_signature_data ?? null,
        checked: row.checked_signature_data ?? null,
      };
    }
    return map;
  }
  return null;
}

/**
 * Deletes one accomplishment report (admins only; the database policy decides). A delete the policy blocks removes
 * no row and raises no error, so the deleted row is read back to tell success from "not allowed".
 */
export async function deleteAccomplishmentReport(
  sb: SupabaseClient,
  reportId: string,
): Promise<{ ok: boolean; errorMessage: string | null }> {
  const { data, error } = await sb.from('accomplishment_reports').delete().eq('id', reportId).select('id');
  if (error) return { ok: false, errorMessage: error.message };
  if (!data || data.length === 0) {
    return { ok: false, errorMessage: 'Not deleted: only admins can delete reports, or it was already removed.' };
  }
  return { ok: true, errorMessage: null };
}

/**
 * Looks up the logs a report was built from, by id, wherever they fall in time (so a log the operator corrected
 * into another day is still found). Logs the caller cannot read simply do not come back. A failed lookup returns
 * `ok: false`: callers then skip their pre-check, because the database enforces the same rules when it saves.
 */
export async function fetchLinkedLogs(
  sb: SupabaseClient,
  orgId: string,
  ids: readonly string[],
): Promise<{ ok: boolean; logs: DailyActivityRow[] }> {
  if (!ids.length) return { ok: true, logs: [] };
  const { data, error } = await sb
    .from('daily_activities')
    .select(DAILY_ACTIVITY_LINKED_LOG_COLUMNS)
    .eq('organization_id', orgId)
    .in('id', ids as string[]);
  if (error || !Array.isArray(data)) return { ok: false, logs: [] };
  return { ok: true, logs: data as unknown as DailyActivityRow[] };
}
