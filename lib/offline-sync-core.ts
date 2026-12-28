import type { SupabaseClient } from '@supabase/supabase-js';
import { rowAlreadyMatchesPatch } from './offline-patch.ts';
import { resolveReportInsertConflict } from './offline-sync-report-conflict.ts';
import { buildPmActualPerformerIds } from './pm-credit.ts';
import { autoLinkPmForActivity } from './pm-activity-sync-api.ts';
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

const CONFLICT_ERROR_MESSAGE =
  'Conflict: this record was updated by someone else while you were offline. Refresh to review the latest version or discard this queued edit.';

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
/** Marks a queued log that was sent for admin approval rather than saved. */
export const HELD_FOR_ADMIN = '__heldForAdmin';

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
  // The queue retains the exact PM chosen in the form, including early or late work.
  const pmTaskId = !isSample && typeof body.pm_task_id === 'string' ? body.pm_task_id : null;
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
    } else if (!isSample && /within the last \d+ days/.test(ins.error.message)) {
      // Too old to enter directly: hand it to an admin (107) so it does not sit on this phone forever.
      const held = await sb.from('late_log_requests').insert({
        id: body.id, organization_id: body.organization_id, submitted_by: body.logged_by,
        payload: { ...body, tat_justification: tatJustification, keep_job_order_open: keepJoOpen },
      });
      if (held.error && held.error.code !== '23505') throw new Error(ins.error.message);
      return { ...body, [HELD_FOR_ADMIN]: true };
    } else {
      throw new Error(ins.error.message);
    }
  }
  if (!row) throw new Error('Activity was not saved');

  // Side effects are re-run on retry; they only move a task/job order forward, never duplicate rows.
  // Never mark real PM tasks or job orders completed when syncing a 24h sample log.
  if (!isSample && pmTaskId && 'pm_task_id' in row && row.pm_task_id !== pmTaskId) {
    throw new Error('Conflict: saved activity has a different PM link. Check PM Plan.');
  }
  const effectivePmTaskId = pmTaskId;
  if (effectivePmTaskId) {
    const notes = typeof payload.notes === 'string' ? payload.notes : '';
    const type = typeof payload.activity_type === 'string' ? payload.activity_type : 'activity';
    const leadId = typeof payload.lead_operator_id === 'string' ? payload.lead_operator_id : null;
    const crewIds = Array.isArray(payload.crew_operator_ids) ? payload.crew_operator_ids.filter((id): id is string => typeof id === 'string') : [];
    const performedBy = buildPmActualPerformerIds(leadId, crewIds);
    const basePmPatch = { status: 'done', completed_at: activityDate, remarks: notes || `Synced from offline activity (${type})` };
    const r = await sb
      .from('pm_tasks')
      .update(performedBy.length > 0 ? { ...basePmPatch, completed_by_operator_ids: performedBy } : basePmPatch)
      .eq('id', effectivePmTaskId)
      .eq('status', 'planned');
    if (r.error) throw new Error(r.error.message);
  } else if (!isSample && !row.pm_task_id && activityDate && typeof row.id === 'string' && typeof row.activity_type === 'string') {
    await autoLinkPmForActivity(sb, {
      id: row.id, activity_type: row.activity_type, activity_date: activityDate, pm_task_id: null, is_sample: false,
      location_id: typeof body.location_id === 'string' ? body.location_id : null,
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
  const expected = typeof expectedStatus === 'string' && expectedStatus.trim() ? expectedStatus.trim() : null;

  let query = sb.from('pm_tasks').update(dbPatch).eq('id', taskId);
  if (expected) query = query.eq('status', expected);
  const res = await query.select('id, status').maybeSingle();
  if (res.error) throw new Error(res.error.message);
  if (!res.data) {
    if (expected) {
      const current = await sb.from('pm_tasks').select(PM_TASK_COLUMNS).eq('id', taskId).maybeSingle();
      if (!current.error && current.data) {
        const cur = current.data as Row;
        const statusOnlyPatch =
          !('completed_at' in dbPatch) &&
          !('remarks' in dbPatch) &&
          !('completed_by_operator_ids' in dbPatch);
        const ambiguousOtherCompletion =
          statusOnlyPatch &&
          (cur.completed_at != null ||
            cur.remarks != null ||
            (Array.isArray(cur.completed_by_operator_ids) && cur.completed_by_operator_ids.length > 0));
        if (!ambiguousOtherCompletion && rowAlreadyMatchesPatch(cur, dbPatch)) {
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
    .upsert(body, { onConflict: 'id' })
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
      .upsert(legacyBody, { onConflict: 'id' })
      .select(PAVIA_DAILY_READING_SYNC_COLUMNS_LEGACY)
      .single();
  }
  if (res.error) throw new Error(res.error.code==='23505' ? 'Conflict: Pavia readings already saved for this date. Reload the daily form.' : res.error.message);
  if (!res.data) throw new Error('Pavia Plant daily reading was not saved');
  return res.data as Row;
}

export { OUTBOX_LOCK, withOutboxFlushLock } from './offline-lock.ts';
export { rowAlreadyMatchesPatch } from './offline-patch.ts';
export * from './offline-queue-policy.ts';
export * from './offline-queue-labels.ts';
