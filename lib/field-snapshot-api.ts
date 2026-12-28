import { isMissingGensetsTableError } from '@/lib/gensets';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './supabase/database.types.ts';
import { addIsoDays } from './date.ts';
import { computePermissions } from './permissions.ts';
import { fetchPmLocations, isMissingPmLocationsTableError, type PmLocationRow } from './pm-locations.ts';
import type { GensetRow } from './gensets.ts';
import { isMissingPaviaPlantTableError } from './pavia-plant-ops.ts';
import {
  buildOwnActivityOrFilter,
  DAILY_ACTIVITY_LIST_COLUMNS,
  PM_TASK_COLUMNS,
} from './query-columns.ts';
import { reviewWindowStart } from './activity-review-queue.ts';
import { isMissingSignatureSchemaError } from './signature-utils.ts';
import type { DailyActivityRow } from './activity-types.ts';
import type { ActivityProfileLookup } from './activity-report-parameters.ts';
import {
  loadFieldReferenceSnapshot,
  saveFieldReferenceSnapshot,
  type FieldReferenceSnapshot,
  type FieldSnapshotArea,
  type FieldSnapshotTask,
} from './offline-queue.ts';

export type FieldSnapshotFetchResult =
  | { status: 'unauthenticated' }
  | { status: 'error'; message: string }
  | { status: 'ok'; snapshot: FieldReferenceSnapshot; warning?: string };

/**
 * Fetches the authenticated user's live field reference snapshot (profile, signature,
 * permissions, operators, shifts, areas, assignments, standby, PM tasks, activities,
 * review queue, PM locations, gensets, and Pavia Plant today-logged status), persists
 * it into per-user IndexedDB storage, and returns the updated snapshot.
 */
export async function fetchAndPersistFieldSnapshot(
  sb: SupabaseClient<Database>,
  targetDate: string,
  onCachedLoaded?: (cached: FieldReferenceSnapshot) => void,
): Promise<FieldSnapshotFetchResult> {
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) {
    return { status: 'unauthenticated' };
  }

  const cachedForUser = await loadFieldReferenceSnapshot(user.id);
  if (cachedForUser && onCachedLoaded) {
    onCachedLoaded(cachedForUser);
  }

  const profRes = await sb
    .from('user_profiles')
    .select('organization_id, role, is_active, operator_id, can_approve')
    .eq('id', user.id)
    .maybeSingle();
  const prof = profRes.data;

  let loadedSigData: string | null = null;
  const sigRes = await sb
    .from('user_signatures')
    .select('signature_data')
    .eq('user_id', user.id)
    .maybeSingle();
  if (!sigRes.error) {
    loadedSigData = ((sigRes.data as { signature_data?: string | null } | null)?.signature_data ?? null) as string | null;
  } else if (isMissingSignatureSchemaError(sigRes.error)) {
    const legacySigRes = await sb
      .from('user_profiles')
      .select('signature_data')
      .eq('id', user.id)
      .maybeSingle();
    if (!legacySigRes.error) {
      loadedSigData = ((legacySigRes.data as { signature_data?: string | null } | null)?.signature_data ?? null) as string | null;
    }
  }

  if (!prof || prof.is_active === false || !prof.organization_id) {
    return { status: 'error', message: 'Your account is inactive or missing an organization.' };
  }

  const role = String(prof.role ?? 'viewer');
  let hasLiveEditGrant = false;
  if (role === 'manager') {
    const nowIso = new Date().toISOString();
    const { data: grantRows } = await sb
      .from('edit_grants')
      .select('id')
      .eq('user_id', user.id)
      .is('revoked_at', null)
      .lte('starts_at', nowIso)
      .gt('ends_at', nowIso)
      .limit(1);
    hasLiveEditGrant = Boolean(grantRows && grantRows.length > 0);
  }

  const perms = computePermissions({
    role,
    isActive: true,
    canApproveFlag: prof.can_approve === true,
    hasLiveEditGrant,
  });

  const operatorId = (prof.operator_id ?? null) as string | null;
  const orgId = String(prof.organization_id);
  const prevDate = addIsoDays(targetDate, -1);
  const pmFrom = addIsoDays(targetDate, -14);
  const pmTo = addIsoDays(targetDate, 30);
  const ownActFilter = !perms.canVerifyActivity ? buildOwnActivityOrFilter(user.id, operatorId) : null;

  const [
    areasPrimary,
    ops,
    profilesRes,
    shifts,
    allAsg,
    standby,
    tasksPrimary,
    actTypes,
    dailyActs,
    locationsRes,
    paviaTodayRes,
    gensetsRes,
    openGensetAsgRes,
    facilityRes, ongoingRes, unassignedRes, reviewQueueRes,
  ] = await Promise.all([
    sb.from('area_codes').select('id, code, name, category, sub_sites'),
    sb
      .from('operators')
      .select('id, full_name, position, default_station')
      .eq('is_active', true)
      .order('sort_order'),
    sb
      .from('user_profiles')
      .select('id, full_name, job_title, role')
      .order('full_name'),
    sb
      .from('shift_types')
      .select('id, code, description, start_time, end_time, background_color, text_color, is_off')
      .order('code'),
    sb
      .from('schedule_assignments')
      .select('operator_id, schedule_date, shift_type_id, area_code_id')
      .in('schedule_date', [targetDate, prevDate]),
    sb.from('standby_assignments').select('operator_id, standby_type').eq('schedule_date', targetDate),
    sb
      .from('pm_tasks')
      .select(PM_TASK_COLUMNS)
      .gte('scheduled_date', pmFrom)
      .lte('scheduled_date', pmTo)
      .order('scheduled_date'),
    sb.from('pm_activity_types').select('code, label, short_label, color'),
    (() => {
      let q = sb
        .from('daily_activities')
        .select(DAILY_ACTIVITY_LIST_COLUMNS)
        .eq('activity_date', targetDate)
        .order('created_at', { ascending: false });
      if (ownActFilter) q = q.or(ownActFilter);
      return q;
    })(),
    fetchPmLocations(sb),
    sb.from('pavia_plant_daily_readings').select('id').eq('reading_date', targetDate).limit(1),
    sb
      .from('gensets')
      .select('id, control_no, brand_model, kva_rating, fuel_type, status, current_location, notes')
      .order('control_no'),
    sb.from('genset_assignments').select('genset_id, effective_from').is('effective_to', null),
    sb.rpc('facility_status_at', { p_day: targetDate }),
    sb.from('job_orders').select('id, jo_number, title, site_or_well, source_activity_id, status, assigned_operator_ids')
      .eq('is_sample', false).in('status', ['pending', 'in_progress', 'submitted'])
      .or('source_activity_id.not.is.null,status.eq.in_progress').order('created_at'),
    sb.rpc('work_needing_follow_up'),
    // Flagged + resubmitted logs from the last 14 days (any day) so the field banner is not limited to today.
    (() => {
      let q = sb
        .from('daily_activities')
        .select(DAILY_ACTIVITY_LIST_COLUMNS)
        .gte('activity_date', reviewWindowStart(targetDate))
        .lte('activity_date', targetDate)
        .or('status.eq.flagged,and(status.eq.submitted,review_note.not.is.null)')
        .order('activity_date', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(200);
      if (ownActFilter) q = q.or(ownActFilter);
      return q;
    })(),
  ]);

  const tasksData = (tasksPrimary.data ?? []) as FieldSnapshotTask[];
  const tasksError = tasksPrimary.error;

  const areasRes = areasPrimary.error
    ? await sb.from('area_codes').select('id, code, name, category')
    : areasPrimary;

  const err =
    ops.error?.message ||
    shifts.error?.message ||
    areasRes.error?.message ||
    allAsg.error?.message ||
    standby.error?.message ||
    tasksError?.message ||
    '';
  if (err) {
    return { status: 'error', message: err };
  }

  const partialWarnings = [
    facilityRes.error ? 'facility status (check migration 106)' : '',
    ongoingRes.error || unassignedRes.error ? 'ongoing tasks' : '',
    actTypes.error ? `activity types (${actTypes.error.message})` : '',
    dailyActs.error ? `recent activities (${dailyActs.error.message})` : '',
    locationsRes.error && !isMissingPmLocationsTableError(locationsRes.error)
      ? `saved locations (${locationsRes.error.message})`
      : '',
    profilesRes.error ? `user profiles (${profilesRes.error.message})` : '',
    reviewQueueRes.error ? `logs needing review (${reviewQueueRes.error.message})` : '',
    gensetsRes.error && !isMissingGensetsTableError(gensetsRes.error) ? `gensets (${gensetsRes.error.message})` : '',
    openGensetAsgRes.error ? `genset assignments (${openGensetAsgRes.error.message})` : '',
    paviaTodayRes.error && !isMissingPaviaPlantTableError(paviaTodayRes.error)
      ? `today\u2019s Pavia reading (${paviaTodayRes.error.message})`
      : '',
  ].filter(Boolean);

  const asgRows = (allAsg.data ?? []) as Array<{
    operator_id: string;
    schedule_date: string;
    shift_type_id: string | null;
    area_code_id: string | null;
  }>;

  const nextSnapshot: FieldReferenceSnapshot = {
    userId: user.id,
    orgId,
    role,
    operatorId,
    canClosePm: perms.canClosePm,
    canLogActivity: perms.canLogActivity,
    canLogSampleActivity: perms.canLogSampleActivity,
    canVerifyActivity: perms.canVerifyActivity,
    userSignatureData: loadedSigData,
    savedAt: new Date().toISOString(),
    snapshotDate: targetDate,
    operators: ((ops.data ?? []) as Array<{
      id: string;
      full_name: string;
      position: string | null;
      default_station: string | null;
    }>).map((o) => ({
      id: o.id,
      full_name: o.full_name,
      position: o.position,
      phone_number: null,
      default_station: o.default_station,
    })),
    profiles: profilesRes.error
      ? (cachedForUser?.profiles ?? [])
      : ((profilesRes.data ?? []) as ActivityProfileLookup[]),
    shifts: (shifts.data ?? []) as FieldReferenceSnapshot['shifts'],
    areas: (areasRes.data ?? []) as FieldSnapshotArea[],
    assignments: asgRows
      .filter((r) => r.schedule_date === targetDate)
      .map(({ operator_id, shift_type_id, area_code_id }) => ({
        operator_id,
        shift_type_id,
        area_code_id,
      })),
    yesterdayAssignments: asgRows
      .filter((r) => r.schedule_date === prevDate)
      .map(({ operator_id, shift_type_id, area_code_id }) => ({
        operator_id,
        shift_type_id,
        area_code_id,
      })),
    standby: (standby.data ?? []) as FieldReferenceSnapshot['standby'],
    tasks: tasksData,
    activityTypes: actTypes.error
      ? (cachedForUser?.activityTypes ?? [])
      : ((actTypes.data ?? []) as FieldReferenceSnapshot['activityTypes']),
    unassignedWork: unassignedRes.data ?? [],
    facilityStatuses: facilityRes.data ?? [],
    ongoingOrders: (ongoingRes.data ?? []) as import('./ongoing-work.ts').WorkOrder[],
    recentActivities: dailyActs.error
      ? (cachedForUser?.recentActivities ?? [])
      : ((dailyActs.data ?? []) as DailyActivityRow[]),
    reviewQueue: reviewQueueRes.error
      ? (cachedForUser?.reviewQueue ?? [])
      : ((reviewQueueRes.data ?? []) as DailyActivityRow[]),
    pmLocations: locationsRes.error
      ? (cachedForUser?.pmLocations ?? [])
      : ((locationsRes.data ?? []) as PmLocationRow[]),
    gensets: (() => {
      if (gensetsRes.error) return cachedForUser?.gensets ?? [];
      const assignedMap = new Map<string, string>();
      if (!openGensetAsgRes.error && Array.isArray(openGensetAsgRes.data)) {
        for (const r of openGensetAsgRes.data as Array<{ genset_id: string; effective_from: string }>) {
          if (r.genset_id && r.effective_from) assignedMap.set(r.genset_id, r.effective_from);
        }
      }
      return ((gensetsRes.data ?? []) as GensetRow[]).map((g) => ({
        ...g,
        assigned_at: assignedMap.get(g.id) ?? null,
      }));
    })(),
    canManagePmLocations: perms.canEditSchedule,
    paviaTodayReadingLogged:
      isMissingPaviaPlantTableError(paviaTodayRes.error) || Boolean(paviaTodayRes.error)
        ? undefined
        : (paviaTodayRes.data ?? []).length > 0,
  };

  await saveFieldReferenceSnapshot(nextSnapshot);

  return {
    status: 'ok',
    snapshot: nextSnapshot,
    warning:
      partialWarnings.length > 0
        ? `Could not refresh all field data: ${partialWarnings.join(' · ')}`
        : undefined,
  };
}
