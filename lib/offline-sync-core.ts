import type { SupabaseClient } from '@supabase/supabase-js';
import { classifySyncError } from './error-utils.ts';
import { resolveReportInsertConflict } from './offline-sync-report-conflict.ts';
import { buildPmActualPerformerIds, isMissingCompletedByColumnError } from './pm-credit.ts';
import { autoLinkPmForActivity, resolveOfflinePmTaskId } from './pm-activity-sync-api.ts';
import {
  ACCOMPLISHMENT_REPORT_COLUMNS,
  ACCOMPLISHMENT_REPORT_COLUMNS_058,
  DAILY_ACTIVITY_LIST_COLUMNS,
  JOB_ORDER_COLUMNS, JOB_ORDER_COLUMNS_LEGACY,
  PAVIA_DAILY_READING_SYNC_COLUMNS,
  PAVIA_DAILY_READING_SYNC_COLUMNS_LEGACY,
  PM_TASK_COLUMNS,
  SHIFT_HANDOVER_COLUMNS,
} from './query-columns.ts';

function syncReturnColumnsForTable(table: 'daily_activities' | 'accomplishment_reports' | 'job_orders', legacyCols = false): string {
  if (table === 'daily_activities') return DAILY_ACTIVITY_LIST_COLUMNS;
  if (table === 'accomplishment_reports') {
    return legacyCols ? ACCOMPLISHMENT_REPORT_COLUMNS : ACCOMPLISHMENT_REPORT_COLUMNS_058;
  }
  return legacyCols ? JOB_ORDER_COLUMNS_LEGACY : JOB_ORDER_COLUMNS;
}

export const OFFLINE_BLOB_PREFIX = 'offline-blob://';

export function extractOfflineBlobId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(OFFLINE_BLOB_PREFIX)) return null;
  const id = trimmed.slice(OFFLINE_BLOB_PREFIX.length).trim();
  return id || null;
}

export type PhotoUploader = (
  sb: SupabaseClient,
  orgId: string,
  dataUrl: string,
  opts: { fileStem: string; requireStorage: true; sample?: boolean },
) => Promise<{ url: string; storagePath: string | null }>;

type Row = Record<string, unknown>;

export function newClientId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  // RFC4122 v4 fallback for very old browsers
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Determines whether a queued offline record belongs to the given signed-in user.
 * Prevents queued field logs/reports on a shared device from syncing under another user's session.
 * Fails closed when `userId` is provided and the item has no explicit owner attribution.
 */
export function isOwnedByUser(
  item: { ownerUserId?: string | null; payload?: Row },
  userId?: string | null,
): boolean {
  if (!userId || !userId.trim()) return true;
  if (typeof item.ownerUserId === 'string' && item.ownerUserId.trim()) {
    return item.ownerUserId === userId;
  }
  const payload = item.payload ?? {};
  const payloadOwner =
    (typeof payload.logged_by === 'string' && payload.logged_by.trim() ? payload.logged_by : null) ??
    (typeof payload.submitted_by === 'string' && payload.submitted_by.trim() ? payload.submitted_by : null);
  if (payloadOwner) {
    return payloadOwner === userId;
  }
  return false;
}

/**
 * Human-readable summary for a queued field activity item in the offline queue inspector.
 */
export function describeQueuedActivity(payload: Row, editingId?: string | null): { title: string; subtitle: string } {
  const rawType = typeof payload.activity_type === 'string' ? payload.activity_type : 'field_activity';
  const typeLabel = rawType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const isUpdate = typeof editingId === 'string' && editingId.trim().length > 0;
  const date = typeof payload.activity_date === 'string' ? payload.activity_date : '';
  const modernLocation = [
    typeof payload.site_or_well === 'string' ? payload.site_or_well.trim() : '',
    typeof payload.block_lot === 'string' ? payload.block_lot.trim() : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const legacyLocation =
    typeof payload.sub_site === 'string' && payload.sub_site.trim()
      ? payload.sub_site.trim()
      : typeof payload.location_note === 'string' && payload.location_note.trim()
        ? payload.location_note.trim()
        : '';
  const location = modernLocation || legacyLocation;
  const notes = typeof payload.notes === 'string' ? payload.notes.trim() : '';
  const subtitleParts = [date, location, notes ? notes.slice(0, 60) : ''].filter(Boolean);
  return {
    title: isUpdate ? `${typeLabel} (Update)` : typeLabel,
    subtitle: subtitleParts.join(' · ') || 'Queued field log',
  };
}

/**
 * Human-readable summary for a queued accomplishment report in the offline queue inspector.
 */
export function describeQueuedReport(payload: Row, editingId: string | null): { title: string; subtitle: string } {
  const date = typeof payload.report_date === 'string' ? payload.report_date : '';
  const status = typeof payload.status === 'string' ? payload.status : 'draft';
  const entryCount = Array.isArray(payload.entries) ? payload.entries.length : 0;
  const action = editingId ? 'Update' : status === 'submitted' ? 'Submit' : 'Save draft';
  const subtitleParts = [
    date,
    entryCount > 0 ? `${entryCount} row${entryCount === 1 ? '' : 's'}` : '',
    status === 'submitted' ? 'Pending send to head' : 'Draft',
  ].filter(Boolean);
  return {
    title: `Shift Report (${action})`,
    subtitle: subtitleParts.join(' · ') || 'Queued shift report',
  };
}

export type OfflineMutationKind = 'pm_task_status' | 'shift_handover' | 'job_order_status' | 'pavia_daily_reading';

export function describeQueuedMutation(kind: OfflineMutationKind, payload: Row): { title: string; subtitle: string } {
  if (kind === 'pavia_daily_reading') {
    const rDate = typeof payload.reading_date === 'string' ? payload.reading_date : 'Daily';
    const power = payload.power_meter_kwh != null ? `${String(payload.power_meter_kwh)} kWh` : '';
    const dist = payload.distribution_m3 != null ? `${String(payload.distribution_m3)} m³ Dist` : '';
    return {
      title: `Pavia Plant Meters (${rDate})`,
      subtitle: [power, dist].filter(Boolean).join(' · ') || 'Queued Pavia Plant meter reading',
    };
  }
  if (kind === 'pm_task_status') {
    const status = typeof payload.status === 'string' ? payload.status : 'updated';
    const action = status === 'done' ? 'Mark Done' : status === 'planned' ? 'Reopen' : status;
    const taskTitle = typeof payload.taskTitle === 'string' ? payload.taskTitle : 'PM Task';
    const completedAt = typeof payload.completed_at === 'string' ? payload.completed_at : '';
    const remarks = typeof payload.remarks === 'string' ? payload.remarks : '';
    return {
      title: `PM Task (${action})`,
      subtitle: [taskTitle, completedAt, remarks].filter(Boolean).join(' · ') || 'Queued PM status change',
    };
  }
  if (kind === 'shift_handover') {
    const date = typeof payload.handover_date === 'string' ? payload.handover_date : '';
    const plant = typeof payload.plant_status === 'string' ? payload.plant_status : '';
    const summary = typeof payload.summary === 'string' ? payload.summary : '';
    return {
      title: 'Shift Handover',
      subtitle: [date, plant, summary].filter(Boolean).join(' · ') || 'Queued handover note',
    };
  }
  const joNumber = typeof payload.joNumber === 'string' && payload.joNumber ? payload.joNumber : 'Update';
  const status = typeof payload.status === 'string' ? payload.status : 'updated';
  const tat = typeof payload.tat_justification === 'string' ? payload.tat_justification : '';
  return {
    title: `Job Order (${joNumber})`,
    subtitle: [status, tat].filter(Boolean).join(' · ') || 'Queued job order update',
  };
}

const CONFLICT_ERROR_MESSAGE =
  'Conflict: this record was updated by someone else while you were offline. Refresh to review the latest version or discard this queued edit.';

const ISO_TIMESTAMP_PREFIX_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function patchValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a == null && b == null) return true;
  if (typeof a === 'string' && typeof b === 'string') {
    if (ISO_TIMESTAMP_PREFIX_RE.test(a) && ISO_TIMESTAMP_PREFIX_RE.test(b)) {
      const ta = Date.parse(a);
      const tb = Date.parse(b);
      if (Number.isFinite(ta) && Number.isFinite(tb)) return ta === tb;
    }
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!patchValuesEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a).filter((k) => a[k] !== undefined);
    const keysB = Object.keys(b).filter((k) => b[k] !== undefined);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!patchValuesEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

/**
 * Checks whether the current server row already reflects every field in `patch`
 * (used when a conditional optimistic-concurrency update affects 0 rows so lost-response
 * retries do not raise false conflicts).
 */
export function rowAlreadyMatchesPatch(serverRow: Row, patch: Row): boolean {
  let compared = 0;
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined || key === 'updated_at') continue;
    compared += 1;
    if (!patchValuesEqual(serverRow[key], val)) return false;
  }
  return compared > 0;
}

/** Formats the sign-out warning message across queued mutations/logs and saved form drafts. */
export function describeSignOutOfflineWarning(summary: { queued: number; drafts: number }): string {
  const { queued, drafts } = summary;
  const parts: string[] = [];
  if (queued > 0) {
    parts.push(`${queued} queued offline item${queued === 1 ? '' : 's'} not yet uploaded`);
  }
  if (drafts > 0) {
    parts.push(`${drafts} saved form draft${drafts === 1 ? '' : 's'} (including attached photos)`);
  }
  if (parts.length === 0) return '';
  return `You have ${parts.join(' and ')} on this device. Signing out will permanently delete your unsaved and queued offline work so it cannot leak to the next user.`;
}

function stripWave2OptionalCols(row: Row): Row {
  const {
    location_id: _a,
    genset_id: _b,
    genset_assigned_at: _c,
    prepared_signature_data: _d,
    verified_signature_data: _e,
    checked_signature_data: _f,
    ...rest
  } = row;
  void _a;
  void _b;
  void _c;
  void _d;
  void _e;
  void _f;
  return rest;
}

function isMissingWave2SyncColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === '42703' || err.code === 'PGRST204') return true;
  const msg = err.message ?? '';
  return /(?:location_id|genset_id|genset_assigned_at|source_activity_id|prepared_signature_data|verified_signature_data|checked_signature_data).*(?:does not exist|schema cache)/i.test(msg);
}

async function updateWithOptimisticConcurrency(
  sb: SupabaseClient,
  table: 'daily_activities' | 'accomplishment_reports' | 'job_orders',
  targetEditId: string,
  patch: Row,
  expectedUpdatedAt: string | null | undefined,
  fallbackErrorMsg: string,
): Promise<Row> {
  const expectedTs =
    typeof expectedUpdatedAt === 'string' && expectedUpdatedAt.trim() ? expectedUpdatedAt.trim() : null;
  const runUpdate = (p: Row, cols: string) => {
    let query = sb.from(table).update(p).eq('id', targetEditId);
    if (expectedTs) query = query.eq('updated_at', expectedTs);
    return expectedTs ? query.select(cols).maybeSingle() : query.select(cols).single();
  };
  let useLegacyCols = false;
  let upd = await runUpdate(patch, syncReturnColumnsForTable(table, false));
  if (
    upd.error &&
    (table === 'daily_activities' || table === 'accomplishment_reports' || table === 'job_orders') &&
    isMissingWave2SyncColumnError(upd.error)
  ) {
    useLegacyCols = true;
    upd = await runUpdate(stripWave2OptionalCols(patch), syncReturnColumnsForTable(table, true));
  }
  if (expectedTs) {
    if (upd.error) {
      throw new Error(upd.error.message);
    }
    if (!upd.data) {
      const current = await sb
        .from(table)
        .select(syncReturnColumnsForTable(table, useLegacyCols))
        .eq('id', targetEditId)
        .maybeSingle();
      if (!current.error && current.data) {
        const currentData: unknown = current.data;
        const cur = currentData as Row;
        const ambiguousCompletedJo =
          table === 'job_orders' &&
          !('completed_at' in patch) &&
          !('tat_justification' in patch) &&
          (cur.completed_at != null || cur.tat_justification != null);
        if (!ambiguousCompletedJo && rowAlreadyMatchesPatch(cur, patch)) {
          return cur;
        }
      }
      throw new Error(CONFLICT_ERROR_MESSAGE);
    }
    const updData: unknown = upd.data;
    return updData as Row;
  }
  if (upd.error || !upd.data) {
    throw new Error(upd.error?.message || fallbackErrorMsg);
  }
  const updData: unknown = upd.data;
  return updData as Row;
}

/**
 * Pushes one queued field activity to the server so that retrying after ANY partial failure is safe:
 *  - the row carries a client-generated id, so a retry after a lost response hits the primary key
 *    (23505) and is treated as "already synced" instead of inserting a duplicate;
 *  - photos use deterministic file names (queueId + index), so a retry overwrites nothing and
 *    orphans nothing; an "already exists" storage error counts as success;
 *  - a photo that cannot be uploaded throws, so the item stays queued rather than saving a
 *    multi-megabyte base64 string into the database row.
 * Throws on any failure; the caller keeps the item queued.
 */
export async function syncQueuedActivity(
  sb: SupabaseClient,
  queueId: string,
  payload: Row,
  upload: PhotoUploader,
  editingId?: string | null,
  expectedUpdatedAt?: string | null,
): Promise<Row> {
  const body: Row = { ...payload };
  const tatJustification = typeof body.tat_justification === 'string' ? body.tat_justification.trim() || null : null;
  const keepJoOpen = body.keep_job_order_open === true;
  delete body.tat_justification; delete body.keep_job_order_open;

  const orgId = typeof body.organization_id === 'string' ? body.organization_id : '';
  if (Array.isArray(body.photo_urls) && body.photo_urls.length > 0 && orgId) {
    const urls: string[] = [];
    const paths: string[] = Array.isArray(body.photo_storage_paths)
      ? body.photo_storage_paths.filter((p): p is string => typeof p === 'string')
      : [];
    let i = 0;
    for (const raw of body.photo_urls) {
      i += 1;
      if (typeof raw !== 'string') continue;
      if (raw.startsWith('data:image/') || raw.startsWith(OFFLINE_BLOB_PREFIX)) {
        const up = await upload(sb, orgId, raw, { fileStem: `${queueId}-${i}`, requireStorage: true, sample: body.is_sample === true });
        urls.push(up.url);
        if (up.storagePath && !paths.includes(up.storagePath)) paths.push(up.storagePath);
      } else {
        urls.push(raw);
      }
    }
    body.photo_urls = urls;
    body.photo_storage_paths = paths;
  }

  const targetEditId = typeof editingId === 'string' && editingId.trim() ? editingId.trim() : null;
  if (targetEditId) {
    const {
      id: _dropId,
      organization_id: _dropOrgId,
      logged_by: _dropLoggedBy,
      created_at: _dropCreatedAt,
      activity_date: _dropActivityDate,
      is_sample: _dropIsSample,
      pm_task_id: _dropPmTaskId,
      job_order_id: _dropJobOrderId,
      ...patch
    } = body;
    return updateWithOptimisticConcurrency(
      sb,
      'daily_activities',
      targetEditId,
      patch,
      expectedUpdatedAt,
      'Activity update failed',
    );
  }

  if (typeof body.id !== 'string' || !body.id) body.id = newClientId();
  const isSample = body.is_sample === true;
  const activityDate = typeof body.activity_date === 'string' ? body.activity_date : null;
  let pmTaskId = !isSample && typeof body.pm_task_id === 'string' ? body.pm_task_id : null;
  if (pmTaskId && activityDate) {
    const resolved = await resolveOfflinePmTaskId(sb, {
      pmTaskId,
      activityDate,
      activityType: typeof body.activity_type === 'string' ? body.activity_type : '',
      siteOrWell: typeof body.site_or_well === 'string' ? body.site_or_well : null,
    });
    pmTaskId = resolved.pmTaskId;
    body.pm_task_id = pmTaskId;
  }

  let ins = await sb.from('daily_activities').insert(body).select(DAILY_ACTIVITY_LIST_COLUMNS).single();
  if (ins.error && isMissingWave2SyncColumnError(ins.error)) {
    ins = await sb
      .from('daily_activities')
      .insert(stripWave2OptionalCols(body))
      .select(DAILY_ACTIVITY_LIST_COLUMNS)
      .single();
  }
  let row = ins.data as Row | null;
  if (ins.error) {
    if (ins.error.code === '23505') {
      const existing = await sb
        .from('daily_activities')
        .select(DAILY_ACTIVITY_LIST_COLUMNS)
        .eq('id', body.id as string)
        .maybeSingle();
      if (existing.error || !existing.data) throw new Error(ins.error.message);
      row = existing.data as Row;
    } else {
      throw new Error(ins.error.message);
    }
  }
  if (!row) throw new Error('Activity was not saved');

  // Side effects are re-run on retry; they only move a task/job order forward, never duplicate rows.
  // Never mark real PM tasks or job orders completed when syncing a 24h sample log.
  const effectivePmTaskId = !isSample && typeof row.pm_task_id === 'string' ? row.pm_task_id : pmTaskId;
  if (effectivePmTaskId) {
    const notes = typeof payload.notes === 'string' ? payload.notes : '';
    const type = typeof payload.activity_type === 'string' ? payload.activity_type : 'activity';
    const leadId = typeof payload.lead_operator_id === 'string' ? payload.lead_operator_id : null;
    const crewIds = Array.isArray(payload.crew_operator_ids) ? payload.crew_operator_ids.filter((id): id is string => typeof id === 'string') : [];
    const performedBy = buildPmActualPerformerIds(leadId, crewIds);
    const basePmPatch = { status: 'done', completed_at: activityDate, remarks: notes || `Synced from offline activity (${type})` };
    let r = await sb.from('pm_tasks').update(performedBy.length > 0 ? { ...basePmPatch, completed_by_operator_ids: performedBy } : basePmPatch).eq('id', effectivePmTaskId).neq('status', 'done');
    if (r.error && performedBy.length > 0 && isMissingCompletedByColumnError(r.error)) {
      r = await sb.from('pm_tasks').update(basePmPatch).eq('id', effectivePmTaskId).neq('status', 'done');
    }
    if (r.error) throw new Error(r.error.message);
  } else if (!isSample && activityDate && typeof row.id === 'string' && typeof row.activity_type === 'string') {
    await autoLinkPmForActivity(sb, {
      id: row.id, activity_type: row.activity_type, activity_date: activityDate, pm_task_id: null, is_sample: false,
      site_or_well: typeof row.site_or_well === 'string' ? row.site_or_well : null,
      status: typeof row.status === 'string' ? row.status : 'submitted',
      lead_operator_id: typeof row.lead_operator_id === 'string' ? row.lead_operator_id : null,
      crew_operator_ids: Array.isArray(row.crew_operator_ids) ? row.crew_operator_ids.filter((id): id is string => typeof id === 'string') : [],
      notes: typeof row.notes === 'string' ? row.notes : null,
    });
  }
  const jobOrderId = !isSample && typeof payload.job_order_id === 'string' ? payload.job_order_id : null;
  if (jobOrderId) {
    const jobCompletedAt = (typeof payload.completed_at === 'string' && payload.completed_at.trim()) || (typeof payload.created_at === 'string' && payload.created_at.trim()) || new Date().toISOString();
    const joPatch = keepJoOpen ? { status: 'in_progress', completed_at: null } : { status: 'submitted', completed_at: jobCompletedAt, ...(tatJustification ? { tat_justification: tatJustification } : {}) };
    const r = await sb.from('job_orders').update(joPatch).eq('id', jobOrderId).neq('status', keepJoOpen ? 'in_progress' : 'submitted');
    if (r.error) throw new Error(r.error.message);
  }
  return row;
}

/**
 * Pushes one queued accomplishment report to the server idempotently:
 *  - new reports carry a client-generated UUID so a retry after a lost response hits 23505
 *    and resolves cleanly instead of creating duplicate shift reports;
 *  - edits target the existing editingId row directly.
 * Throws on any failure so the caller keeps the report queued and records the error.
 */
export async function syncQueuedReport(
  sb: SupabaseClient,
  editingId: string | null,
  payload: Row,
  expectedUpdatedAt?: string | null,
): Promise<Row> {
  const targetEditId = typeof editingId === 'string' && editingId.trim() ? editingId.trim() : null;
  if (targetEditId) {
    const { id: _dropId, ...patch } = payload;
    return updateWithOptimisticConcurrency(
      sb,
      'accomplishment_reports',
      targetEditId,
      patch,
      expectedUpdatedAt,
      'Report update failed',
    );
  }

  const body: Row = { ...payload };
  if (typeof body.id !== 'string' || !body.id) body.id = newClientId();

  let ins = await sb
    .from('accomplishment_reports')
    .insert(body)
    .select(syncReturnColumnsForTable('accomplishment_reports', false))
    .single();
  let useLegacyCols = false;
  if (ins.error && isMissingWave2SyncColumnError(ins.error)) {
    useLegacyCols = true;
    ins = await sb
      .from('accomplishment_reports')
      .insert(stripWave2OptionalCols(body))
      .select(syncReturnColumnsForTable('accomplishment_reports', true))
      .single();
  }
  let row = ins.data as Row | null;
  if (ins.error) {
    row = await resolveReportInsertConflict(sb, ins.error, body, {
      cols: syncReturnColumnsForTable('accomplishment_reports', useLegacyCols),
      update: (id, patch) =>
        updateWithOptimisticConcurrency(sb, 'accomplishment_reports', id, patch, null, 'Report update failed'),
    });
  }
  if (!row) throw new Error('Report was not saved');
  return row;
}

/**
 * Syncs a queued PM task completion or reopen with an expected-status check to surface concurrent
 * schedule/status changes as conflicts instead of silently overwriting them.
 */
export async function syncQueuedPmTaskStatus(
  sb: SupabaseClient,
  taskId: string,
  patch: Row,
  expectedStatus?: string | null,
): Promise<Row> {
  const { taskTitle: _omitTitle, ...dbPatch } = patch;
  const { completed_by_operator_ids: _omitCompletedBy, ...basePatch } = dbPatch;
  const expected = typeof expectedStatus === 'string' && expectedStatus.trim() ? expectedStatus.trim() : null;

  const runUpdate = async (body: Row) => {
    let query = sb.from('pm_tasks').update(body).eq('id', taskId);
    if (expected) query = query.eq('status', expected);
    return query.select('id, status').maybeSingle();
  };

  let effectivePatch = dbPatch;
  let res = await runUpdate(dbPatch);
  if (res.error && 'completed_by_operator_ids' in dbPatch && isMissingCompletedByColumnError(res.error)) {
    effectivePatch = basePatch;
    res = await runUpdate(basePatch);
  }
  if (res.error) throw new Error(res.error.message);
  if (!res.data) {
    if (expected) {
      const current = await sb.from('pm_tasks').select(PM_TASK_COLUMNS).eq('id', taskId).maybeSingle();
      if (!current.error && current.data) {
        const cur = current.data as Row;
        const statusOnlyPatch =
          !('completed_at' in effectivePatch) &&
          !('remarks' in effectivePatch) &&
          !('completed_by_operator_ids' in effectivePatch);
        const ambiguousOtherCompletion =
          statusOnlyPatch &&
          (cur.completed_at != null ||
            cur.remarks != null ||
            (Array.isArray(cur.completed_by_operator_ids) && cur.completed_by_operator_ids.length > 0));
        if (!ambiguousOtherCompletion && rowAlreadyMatchesPatch(cur, effectivePatch)) {
          return cur;
        }
      }
      throw new Error(CONFLICT_ERROR_MESSAGE);
    }
    throw new Error('PM task update failed');
  }
  return res.data as Row;
}

/**
 * Inserts a queued shift handover with a client-generated UUID so retries after lost responses
 * hit 23505 and resolve cleanly without duplicating records.
 */
export async function syncQueuedShiftHandover(sb: SupabaseClient, payload: Row): Promise<Row> {
  const body: Row = { ...payload };
  if (typeof body.id !== 'string' || !body.id) body.id = newClientId();

  const ins = await sb.from('shift_handovers').insert(body).select(SHIFT_HANDOVER_COLUMNS).single();
  let row = ins.data as Row | null;
  if (ins.error) {
    if (ins.error.code === '23505') {
      const existing = await sb
        .from('shift_handovers')
        .select(SHIFT_HANDOVER_COLUMNS)
        .eq('id', body.id as string)
        .maybeSingle();
      if (existing.error || !existing.data) throw new Error(ins.error.message);
      row = existing.data as Row;
    } else {
      throw new Error(ins.error.message);
    }
  }
  if (!row) throw new Error('Shift handover was not saved');
  return row;
}

/** Syncs a queued Job Order status transition with optimistic concurrency checking against `updated_at`. */
export async function syncQueuedJobOrderStatus(
  sb: SupabaseClient,
  jobOrderId: string,
  patch: Row,
  expectedUpdatedAt?: string | null,
): Promise<Row> {
  const { joNumber: _omitJoNumber, ...dbPatch } = patch;
  return updateWithOptimisticConcurrency(
    sb,
    'job_orders',
    jobOrderId,
    dbPatch,
    expectedUpdatedAt,
    'Job order update failed',
  );
}

/**
 * Syncs a queued Pavia Plant daily meter reading idempotently (`upsert` on org + reading_date),
 * uploading any queued meter proof photos first.
 */
export async function syncQueuedPaviaDailyReading(
  sb: SupabaseClient,
  queueId: string,
  payload: Row,
  upload?: PhotoUploader,
): Promise<Row> {
  const body: Row = { ...payload };
  const orgId = typeof body.organization_id === 'string' ? body.organization_id : '';
  if (upload && Array.isArray(body.meter_photo_urls) && body.meter_photo_urls.length > 0 && orgId) {
    const urls: string[] = [];
    const paths: string[] = Array.isArray(body.meter_photo_storage_paths)
      ? body.meter_photo_storage_paths.filter((p): p is string => typeof p === 'string')
      : [];
    let idx = 0;
    for (const raw of body.meter_photo_urls) {
      idx += 1;
      if (typeof raw !== 'string') continue;
      if (raw.startsWith('data:image/') || raw.startsWith(OFFLINE_BLOB_PREFIX)) {
        const up = await upload(sb, orgId, raw, {
          fileStem: `pavia-meter-${queueId}-${idx}`,
          requireStorage: true,
        });
        urls.push(up.url);
        if (up.storagePath && !paths.includes(up.storagePath)) paths.push(up.storagePath);
      } else {
        urls.push(raw);
      }
    }
    body.meter_photo_urls = urls;
    body.meter_photo_storage_paths = paths;
  }

  let res = await sb
    .from('pavia_plant_daily_readings')
    .upsert(body, { onConflict: 'organization_id,reading_date' })
    .select(PAVIA_DAILY_READING_SYNC_COLUMNS)
    .single();
  if (
    res.error &&
    (res.error.code === '42703' ||
      res.error.code === 'PGRST204' ||
      /(?:belcy_commercial_m3|custom_meter_readings).*(?:does not exist|schema cache)/i.test(res.error.message ?? ''))
  ) {
    const { belcy_commercial_m3: _dropBelcy, custom_meter_readings: _dropCustom, ...legacyBody } = body;
    void _dropBelcy;
    void _dropCustom;
    res = await sb
      .from('pavia_plant_daily_readings')
      .upsert(legacyBody, { onConflict: 'organization_id,reading_date' })
      .select(PAVIA_DAILY_READING_SYNC_COLUMNS_LEGACY)
      .single();
  }
  if (res.error) throw new Error(res.error.message);
  if (!res.data) throw new Error('Pavia Plant daily reading was not saved');
  return res.data as Row;
}

/** True when a sync error indicates an optimistic-concurrency version or status conflict. */
export function isSyncConflictError(message: string | null | undefined): boolean {
  return Boolean(message && classifySyncError(message) === 'conflict');
}

/** Finds an existing queued activity that represents the same create or edit so repeated offline saves coalesce cleanly. */
export function findCoalescableActivityIndex<
  T extends { editingId?: string | null; ownerUserId?: string | null; payload?: Row },
>(
  queue: T[],
  candidate: { editingId?: string | null; ownerUserId?: string | null; payload?: Row },
): number {
  const cleanEditId = candidate.editingId?.trim() || '';
  if (cleanEditId) {
    return queue.findIndex(
      (item) => (item.editingId?.trim() || '') === cleanEditId && isOwnedByUser(item, candidate.ownerUserId),
    );
  }
  const candId = typeof candidate.payload?.id === 'string' ? candidate.payload.id.trim() : '';
  if (!candId) return -1;
  return queue.findIndex(
    (item) =>
      !(item.editingId?.trim() || '') &&
      typeof item.payload?.id === 'string' &&
      item.payload.id.trim() === candId &&
      isOwnedByUser(item, candidate.ownerUserId),
  );
}

function normalizedOwnerOpId(payload: Row | undefined): string {
  return typeof payload?.operator_id === 'string' && payload.operator_id.trim() ? payload.operator_id.trim() : '';
}

/** Finds an existing queued accomplishment report for the same row ID or (operator + report_date) draft. */
export function findCoalescableReportIndex<
  T extends { editingId: string | null; ownerUserId?: string | null; payload?: Row },
>(
  queue: T[],
  candidate: { editingId: string | null; ownerUserId?: string | null; payload?: Row },
): number {
  const cleanEditId = candidate.editingId?.trim() || '';
  if (cleanEditId) {
    return queue.findIndex(
      (item) => (item.editingId?.trim() || '') === cleanEditId && isOwnedByUser(item, candidate.ownerUserId),
    );
  }
  const candDate = typeof candidate.payload?.report_date === 'string' ? candidate.payload.report_date.trim() : '';
  if (!candDate) return -1;
  const candOpId = normalizedOwnerOpId(candidate.payload);
  return queue.findIndex(
    (item) =>
      !(item.editingId?.trim() || '') &&
      typeof item.payload?.report_date === 'string' &&
      item.payload.report_date.trim() === candDate &&
      normalizedOwnerOpId(item.payload) === candOpId &&
      isOwnedByUser(item, candidate.ownerUserId),
  );
}

/** Finds an existing queued status mutation targeting the same record (excluding append-only shift handovers). */
export function findCoalescableMutationIndex<
  T extends { kind: OfflineMutationKind; targetId: string; ownerUserId?: string | null },
>(
  queue: T[],
  candidate: { kind: OfflineMutationKind; targetId: string; ownerUserId?: string | null },
): number {
  if (candidate.kind === 'shift_handover') return -1;
  return queue.findIndex(
    (item) =>
      item.kind === candidate.kind &&
      item.targetId === candidate.targetId &&
      isOwnedByUser(item, candidate.ownerUserId),
  );
}

/** Maximum automatic retry attempts before pausing auto-sync and flagging an item as needing operator attention. */
export const MAX_OFFLINE_SYNC_ATTEMPTS = 8;

const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 5 * 60_000;

/** Exponential backoff delay (5s -> 10s -> 20s -> 40s -> 80s -> 160s -> 300s cap) based on failed attempt count. */
export function computeBackoffDelayMs(attempts: number): number {
  if (!Number.isFinite(attempts) || attempts <= 0) return 0;
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.floor(attempts) - 1));
}

/** True when a queued item has hit the retry cap or hit an optimistic-concurrency conflict and requires manual attention. */
export function isItemNeedsAttention(item: { attempts?: number; lastError?: string | null }): boolean {
  if (isSyncConflictError(item.lastError)) return true;
  return (item.attempts ?? 0) >= MAX_OFFLINE_SYNC_ATTEMPTS;
}

/**
 * True when a queued item is eligible for automatic background retry:
 * - Not paused for manual attention (conflict or >= MAX_OFFLINE_SYNC_ATTEMPTS)
 * - Backoff window since `lastAttemptAt` has elapsed
 */
export function isItemReadyForAutoRetry(
  item: { attempts?: number; lastAttemptAt?: string | null; lastError?: string | null },
  nowMs = Date.now(),
): boolean {
  if (isItemNeedsAttention(item)) return false;
  const attempts = item.attempts ?? 0;
  if (attempts <= 0 || !item.lastAttemptAt) return true;
  const lastMs = Date.parse(item.lastAttemptAt);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= computeBackoffDelayMs(attempts);
}

/** Returns the earliest valid ISO `queuedAt` timestamp across queued items, or `null`. */
export function getOldestQueuedAt(items: ReadonlyArray<{ queuedAt?: string | null }>): string | null {
  let oldestIso: string | null = null;
  let oldestMs = Infinity;
  for (const item of items) {
    if (!item.queuedAt) continue;
    const ms = Date.parse(item.queuedAt);
    if (Number.isFinite(ms) && ms < oldestMs) {
      oldestMs = ms;
      oldestIso = item.queuedAt;
    }
  }
  return oldestIso;
}

/** Formats the elapsed age of the oldest queued item for field status visibility (e.g. "just now", "14m ago", "2h 10m ago"). */
export function formatQueueAgeLabel(oldestIso: string | null, nowMs = Date.now()): string {
  if (!oldestIso) return '';
  const ms = Date.parse(oldestIso);
  if (!Number.isFinite(ms)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const hours = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  if (hours < 24) return remMin > 0 ? `${hours}h ${remMin}m ago` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export { OUTBOX_LOCK, withOutboxFlushLock } from './offline-lock.ts';

