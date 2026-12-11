import type { SupabaseClient } from '@supabase/supabase-js';
import { INCIDENT_REPORT_COLUMNS } from './query-columns.ts';
import {
  INCIDENT_DEFAULT_LOCATION,
  INCIDENT_MAX_PHOTOS,
  isMissingIncidentReportsTableError,
  type IncidentReportDraftInput,
  type IncidentReportRow,
  type IncidentReportStatus,
} from './incident-reports.ts';
import { deleteActivityPhotos, uploadActivityPhoto } from './image-compress.ts';
import { getErrorMessage } from './error-utils.ts';

export type IncidentApiClientFactory = () => SupabaseClient;

export interface IncidentApiResult<T> {
  data: T | null;
  error: string | null;
  migrationMissing?: boolean;
}

function buildWritePayload(
  orgId: string,
  userId: string,
  operatorId: string | null,
  draft: IncidentReportDraftInput,
  status: IncidentReportStatus,
  isInsert: boolean,
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    status,
    assigned_superior_id: draft.assigned_superior_id || null,
    involved_operator_ids: draft.involved_operator_ids,
    involved_employees: draft.involved_employees.trim(),
    position: draft.position.trim(),
    division_dept: draft.division_dept.trim(),
    immediate_superior: draft.immediate_superior.trim(),
    site_or_well: draft.site_or_well?.trim() || null,
    location: draft.location.trim() || INCIDENT_DEFAULT_LOCATION,
    incident_date: draft.incident_date,
    incident_time: draft.incident_time.trim(),
    incident_details: draft.incident_details.trim(),
    incident_causes: draft.incident_causes.trim(),
    immediate_action_plan: draft.immediate_action_plan.trim(),
    follow_up_recommendation: draft.follow_up_recommendation.trim(),
    prepared_by_name: draft.prepared_by_name.trim(),
    photo_urls: draft.photo_urls.slice(0, INCIDENT_MAX_PHOTOS),
    photo_storage_paths: draft.photo_storage_paths.slice(0, INCIDENT_MAX_PHOTOS),
  };

  if (isInsert) {
    base.organization_id = orgId;
    base.reported_by = userId;
    base.reporter_operator_id = operatorId;
  }

  return base;
}

export async function fetchIncidentReports(
  getClient: IncidentApiClientFactory,
  orgId: string,
  opts?: { limit?: number },
): Promise<IncidentApiResult<IncidentReportRow[]>> {
  try {
    const sb = getClient();
    const { data, error } = await sb
      .from('incident_reports')
      .select(INCIDENT_REPORT_COLUMNS)
      .eq('organization_id', orgId)
      .order('incident_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(opts?.limit ?? 100);

    if (error) {
      if (isMissingIncidentReportsTableError(error)) {
        return { data: [], error: null, migrationMissing: true };
      }
      return { data: null, error: error.message || 'Failed to load incident reports.' };
    }
    return { data: (data ?? []) as unknown as IncidentReportRow[], error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Failed to load incident reports.') };
  }
}

export async function saveIncidentReport(
  getClient: IncidentApiClientFactory,
  opts: {
    id?: string | null;
    orgId: string;
    userId: string;
    operatorId: string | null;
    draft: IncidentReportDraftInput;
    status: 'draft' | 'submitted' | 'returned';
  },
): Promise<IncidentApiResult<IncidentReportRow>> {
  try {
    const sb = getClient();
    const isInsert = !opts.id;
    const payload = buildWritePayload(
      opts.orgId,
      opts.userId,
      opts.operatorId,
      opts.draft,
      opts.status,
      isInsert,
    );

    const res = isInsert
      ? await sb
          .from('incident_reports')
          .insert(payload)
          .select(INCIDENT_REPORT_COLUMNS)
          .single()
      : await sb
          .from('incident_reports')
          .update(payload)
          .eq('id', opts.id)
          .select(INCIDENT_REPORT_COLUMNS)
          .single();

    if (res.error) {
      if (isMissingIncidentReportsTableError(res.error)) {
        return {
          data: null,
          error: 'Apply migration 076_incident_reports.sql in Supabase before saving incident reports.',
          migrationMissing: true,
        };
      }
      return { data: null, error: res.error.message || 'Failed to save incident report.' };
    }
    return { data: res.data as unknown as IncidentReportRow, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Failed to save incident report.') };
  }
}

export async function noteIncidentReport(
  getClient: IncidentApiClientFactory,
  opts: { id: string; notedByName: string },
): Promise<IncidentApiResult<IncidentReportRow>> {
  try {
    const sb = getClient();
    const { data, error } = await sb
      .from('incident_reports')
      .update({
        status: 'noted',
        noted_by_name: opts.notedByName.trim(),
      })
      .eq('id', opts.id)
      .select(INCIDENT_REPORT_COLUMNS)
      .single();

    if (error) {
      return { data: null, error: error.message || 'Failed to note incident report.' };
    }
    return { data: data as unknown as IncidentReportRow, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Failed to note incident report.') };
  }
}

export async function returnIncidentReport(
  getClient: IncidentApiClientFactory,
  opts: { id: string; returnNote: string },
): Promise<IncidentApiResult<IncidentReportRow>> {
  try {
    const sb = getClient();
    const { data, error } = await sb
      .from('incident_reports')
      .update({
        status: 'returned',
        return_note: opts.returnNote.trim(),
      })
      .eq('id', opts.id)
      .select(INCIDENT_REPORT_COLUMNS)
      .single();

    if (error) {
      return { data: null, error: error.message || 'Failed to return incident report.' };
    }
    return { data: data as unknown as IncidentReportRow, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Failed to return incident report.') };
  }
}

export async function deleteIncidentReport(
  getClient: IncidentApiClientFactory,
  opts: { id: string; photoStoragePaths?: readonly string[] },
): Promise<IncidentApiResult<{ id: string }>> {
  try {
    const sb = getClient();
    const { error } = await sb.from('incident_reports').delete().eq('id', opts.id);
    if (error) {
      return { data: null, error: error.message || 'Failed to delete incident report.' };
    }
    if (opts.photoStoragePaths && opts.photoStoragePaths.length > 0) {
      await deleteActivityPhotos(sb, opts.photoStoragePaths);
    }
    return { data: { id: opts.id }, error: null };
  } catch (err: unknown) {
    return { data: null, error: getErrorMessage(err, 'Failed to delete incident report.') };
  }
}

export async function uploadIncidentPhoto(
  getClient: IncidentApiClientFactory,
  orgId: string,
  file: File,
): Promise<{ url: string; storagePath: string | null; error?: string }> {
  const sb = getClient();
  const res = await uploadActivityPhoto(sb, orgId, file, { filePrefix: 'incident-' });
  if (!res.storagePath) {
    return {
      url: '',
      storagePath: null,
      error: res.uploadError || 'Could not upload photo. Check your connection and try again.',
    };
  }
  return { url: res.url, storagePath: res.storagePath };
}

export async function removeIncidentPhotos(
  getClient: IncidentApiClientFactory,
  storagePaths: readonly string[],
): Promise<void> {
  if (!storagePaths.length) return;
  await deleteActivityPhotos(getClient(), storagePaths);
}
