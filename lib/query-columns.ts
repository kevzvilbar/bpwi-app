const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * All `daily_activities` columns used in list/detail views EXCEPT `signature_data`
 * (base64 PNG signatures are loaded lazily only when printing a Meter Test Certificate).
 */
export const DAILY_ACTIVITY_LIST_COLUMNS =
  'id, organization_id, activity_date, logged_by, lead_operator_id, crew_operator_ids, shift_type_id, area_code_id, site_or_well, block_lot, activity_type, pm_task_id, job_order_id, status, started_at, completed_at, gps_lat, gps_lng, notes, details, photo_urls, photo_storage_paths, photos_expires_at, photos_purged_at, photo_hold, verified_by, verified_at, review_note, is_sample, sample_expires_at, created_at, updated_at';

/** Minimal `daily_activities` columns required to build BPEMS-F-002 accomplishment rows. */
export const DAILY_ACTIVITY_REPORT_COLUMNS =
  'id, activity_date, logged_by, lead_operator_id, crew_operator_ids, shift_type_id, area_code_id, site_or_well, block_lot, activity_type, started_at, completed_at, notes, details';

/** Ultra-slim columns needed for 7/30/90-day KPI aggregations (excludes details JSONB, photos, notes, signatures). */
export const DAILY_ACTIVITY_KPI_COLUMNS =
  'id, activity_date, activity_type, status, logged_by, lead_operator_id, crew_operator_ids, area_code_id, shift_type_id, started_at, completed_at, created_at';

/** Minimal columns needed for recent genset fuel telemetry rows in the KPI tab. */
export const DAILY_ACTIVITY_GENSET_COLUMNS =
  'id, activity_date, activity_type, area_code_id, site_or_well, details';

export const DAILY_ACTIVITY_GENSET_COLUMNS_056 =
  'id, activity_date, activity_type, area_code_id, site_or_well, location_id, genset_id, genset_assigned_at, details';

/** Minimal columns needed for Backwash & Flushing water loss tabulation. */
export const DAILY_ACTIVITY_WATER_LOSS_COLUMNS =
  'id, activity_date, activity_type, status, area_code_id, site_or_well, lead_operator_id, crew_operator_ids, verified_by, started_at, completed_at, details, is_sample';

export const JOB_ORDER_COLUMNS_LEGACY =
  'id, organization_id, jo_number, title, activity_type, priority, area_code_id, site_or_well, block_lot, account_number, account_name, contact_number, description, assigned_operator_ids, deadline, estimated_hours, status, tat_justification, created_by, completed_at, is_sample, sample_expires_at, created_at, updated_at';

export const JOB_ORDER_COLUMNS =
  'id, organization_id, jo_number, title, activity_type, priority, area_code_id, site_or_well, block_lot, account_number, account_name, contact_number, description, assigned_operator_ids, deadline, estimated_hours, status, source_activity_id, tat_justification, created_by, completed_at, is_sample, sample_expires_at, created_at, updated_at';

export const JOB_ORDER_KPI_COLUMNS =
  'id, assigned_operator_ids, status, created_at, completed_at, deadline';

export const SHIFT_HANDOVER_COLUMNS =
  'id, organization_id, handover_date, shift_type_id, area_code_id, outgoing_operator_id, incoming_operator_id, plant_status, summary, pending_items, chemical_fuel_notes, created_by, is_sample, sample_expires_at, created_at';

export const PM_TASK_COLUMNS =
  'id, legacy_key, activity_type, title, locations, asset, assigned_operator_ids, completed_by_operator_ids, scheduled_date, status, completed_at, remarks';

export const PM_TASK_COLUMNS_LEGACY =
  'id, legacy_key, activity_type, title, locations, asset, assigned_operator_ids, scheduled_date, status, completed_at, remarks';

export const PM_TASK_KPI_COLUMNS =
  'id, scheduled_date, completed_at, status, assigned_operator_ids, completed_by_operator_ids';

export const PM_TASK_KPI_COLUMNS_LEGACY =
  'id, scheduled_date, completed_at, status, assigned_operator_ids';

export const PM_TASK_MONITOR_COLUMNS =
  'id, activity_type, title, scheduled_date, completed_at, status, assigned_operator_ids, completed_by_operator_ids';

export const PM_TASK_MONITOR_COLUMNS_LEGACY =
  'id, activity_type, title, scheduled_date, completed_at, status, assigned_operator_ids';

export const ACCOMPLISHMENT_REPORT_COLUMNS =
  'id, organization_id, report_date, shift_type_id, operator_id, submitted_by, assigned_head_id, prepared_by_name, prepared_by_title, checked_by_name, checked_by_title, status, entries, summary_notes, head_remarks, submitted_at, checked_by, checked_at, is_sample, sample_expires_at, created_at, updated_at';

export const ACCOMPLISHMENT_REPORT_COLUMNS_058 =
  'id, organization_id, report_date, shift_type_id, operator_id, submitted_by, assigned_head_id, prepared_by_name, prepared_by_title, prepared_signature_data, checked_by_name, checked_by_title, checked_signature_data, status, entries, summary_notes, head_remarks, submitted_at, checked_by, checked_at, is_sample, sample_expires_at, created_at, updated_at';

/** Slim accomplishment report columns used for daily compliance monitoring and KPI scorecards. */
export const ACCOMPLISHMENT_REPORT_COMPLIANCE_COLUMNS =
  'id, report_date, shift_type_id, operator_id, submitted_by, status, head_remarks, submitted_at, checked_at, prepared_by_name, is_sample, entries';

export const PAVIA_READING_REPORT_COLUMNS =
  'id, reading_date, reading_time, power_meter_kwh, intake_raw_m3, pre_mmf_m3, post_bf_product_m3, distribution_m3, free_water_m3, clarifier_desludging, logged_by, logged_by_operator_id, notes, created_at';

export const PAVIA_READING_REPORT_COLUMNS_LEGACY =
  'id, reading_date, reading_time, power_meter_kwh, intake_raw_m3, pre_mmf_m3, post_bf_product_m3, distribution_m3, free_water_m3, logged_by, logged_by_operator_id, notes, created_at';

export const PAVIA_DAILY_READING_SYNC_COLUMNS =
  'id, organization_id, reading_date, reading_time, power_meter_kwh, intake_raw_m3, pre_mmf_m3, post_bf_product_m3, belcy_commercial_m3, distribution_m3, free_water_m3, custom_meter_readings, active_pumps, clarifier_desludging, meter_photo_urls, meter_photo_storage_paths, logged_by, logged_by_operator_id, notes, verified_by, verified_at, created_at, updated_at';

export const PAVIA_DAILY_READING_SYNC_COLUMNS_LEGACY =
  'id, organization_id, reading_date, reading_time, power_meter_kwh, intake_raw_m3, pre_mmf_m3, post_bf_product_m3, distribution_m3, free_water_m3, active_pumps, clarifier_desludging, meter_photo_urls, meter_photo_storage_paths, logged_by, logged_by_operator_id, notes, verified_by, verified_at, created_at, updated_at';

export const PAVIA_DAILY_READING_COLUMNS =
  'id, organization_id, reading_date, reading_time, power_meter_kwh, intake_raw_m3, pre_mmf_m3, post_bf_product_m3, belcy_commercial_m3, distribution_m3, free_water_m3, custom_meter_readings, meter_reset_flags, meter_photo_urls, meter_photo_storage_paths, product_tank_levels, active_pumps, clarifier_desludging, logged_by, logged_by_operator_id, verified_by, verified_at, notes, created_at, updated_at';

export const PAVIA_DAILY_READING_COLUMNS_LEGACY =
  'id, organization_id, reading_date, reading_time, power_meter_kwh, intake_raw_m3, pre_mmf_m3, post_bf_product_m3, distribution_m3, free_water_m3, meter_reset_flags, logged_by, logged_by_operator_id, verified_by, verified_at, notes, created_at, updated_at';

export const PAVIA_COST_RATE_COLUMNS =
  'id, organization_id, effective_date, power_rate_per_kwh, power_meter_multiplier, pac_cost_per_kg, polymer_cost_per_kg, chlorine_gran_cost_per_kg, chlorine_liq_cost_per_l, bag_filter_5um_cost_per_pc, diesel_cost_per_l, notes, updated_by, created_at, updated_at';

export const PAVIA_PLANT_CONFIG_COLUMNS =
  'id, organization_id, power_meter_multiplier, target_reading_time, power_meter_serial, intake_meter_serial, pre_mmf_meter_serial, post_bf_meter_serial, belcy_meter_serial, distribution_meter_serial, free_water_meter_serial, meter_labels, custom_meters, min_recovery_pct, max_specific_energy_kwh_m3, max_product_turbidity_ntu, max_clarifier_loss_pct, max_pac_dose_mg_l, updated_by, created_at, updated_at';

export const PAVIA_PLANT_CONFIG_COLUMNS_LEGACY =
  'id, organization_id, power_meter_multiplier, target_reading_time, power_meter_serial, intake_meter_serial, pre_mmf_meter_serial, post_bf_meter_serial, distribution_meter_serial, free_water_meter_serial, min_recovery_pct, max_specific_energy_kwh_m3, max_product_turbidity_ntu, max_clarifier_loss_pct, max_pac_dose_mg_l, updated_by, created_at, updated_at';

export const PAVIA_METER_REMARK_COLUMNS =
  'id, organization_id, meter_key, remark_date, status, note, confirmed_by, confirmed_at, resolved_at, resolved_by, resolved_via, resolved_activity_id, resolved_reading_id, resolution_note, created_at, updated_at';

export const PAVIA_METER_REMARK_COLUMNS_BASE =
  'id, organization_id, meter_key, remark_date, status, note, confirmed_by, confirmed_at, resolved_at, resolved_by, resolved_via, resolved_activity_id, resolved_reading_id, created_at, updated_at';

export const INCIDENT_REPORT_COLUMNS =
  'id, organization_id, status, reported_by, reporter_operator_id, assigned_superior_id, involved_operator_ids, involved_employees, position, division_dept, immediate_superior, site_or_well, location, incident_date, incident_time, incident_details, incident_causes, immediate_action_plan, follow_up_recommendation, prepared_by_name, prepared_signature_data, submitted_at, noted_by, noted_at, noted_by_name, noted_signature_data, return_note, photo_urls, photo_storage_paths, created_at, updated_at';

export const CHANGE_REQUEST_ITEM_COLUMNS =
  'id, request_id, organization_id, target_table, target_id, action, operator_id, schedule_date, shift_type_id, area_code_id, standby_type, pm_task_id, pm_title, pm_status, pm_assigned_operator_ids, leave_code, leave_start_date, leave_end_date, notes, original_state, status, rejection_reason, applied_at, created_at';

export const SHIFT_TYPE_COLUMNS =
  'id, code, description, start_time, end_time, duration_hours, is_off, background_color, text_color';

export const AREA_CODE_COLUMNS = 'id, code, name, category, background_color, text_color, sub_sites';

export const ORG_POSITION_COLUMNS =
  'id, organization_id, title, department_group, tier, parent_position_id, secondary_parent_id, holder_user_id, holder_operator_id, fallback_name, shift_badge, color_theme, is_vacant, is_active, sort_order';

/**
 * Builds a validated PostgREST `.or(...)` filter matching `daily_activities` rows owned by
 * the current user (logged by user, led by linked operator, or tagged as crew).
 * Returns `null` when neither identifier is a valid UUID.
 */
export function buildOwnActivityOrFilter(
  userId: string | null | undefined,
  operatorId: string | null | undefined,
): string | null {
  const parts: string[] = [];
  const uid = typeof userId === 'string' ? userId.trim() : '';
  const oid = typeof operatorId === 'string' ? operatorId.trim() : '';

  if (UUID_RE.test(uid)) {
    parts.push(`logged_by.eq.${uid}`);
  }
  if (UUID_RE.test(oid)) {
    parts.push(`lead_operator_id.eq.${oid}`, `crew_operator_ids.cs.{${oid}}`);
  }

  return parts.length > 0 ? parts.join(',') : null;
}

/**
 * Builds a validated PostgREST `.or(...)` filter matching `pavia_plant_daily_readings` rows
 * logged by the current user or linked operator.
 */
export function buildOwnPaviaReadingOrFilter(
  userId: string | null | undefined,
  operatorId: string | null | undefined,
): string | null {
  const parts: string[] = [];
  const uid = typeof userId === 'string' ? userId.trim() : '';
  const oid = typeof operatorId === 'string' ? operatorId.trim() : '';

  if (UUID_RE.test(oid)) {
    parts.push(`logged_by_operator_id.eq.${oid}`);
  }
  if (UUID_RE.test(uid)) {
    parts.push(`logged_by.eq.${uid}`);
  }

  return parts.length > 0 ? parts.join(',') : null;
}

interface PaviaReadingReportQueryChain {
  eq: (col: string, val: string) => PaviaReadingReportQueryChain;
  in: (col: string, vals: string[]) => PaviaReadingReportQueryChain;
  or: (filter: string) => PaviaReadingReportQueryChain;
  then: PromiseLike<{
    data: unknown[] | null;
    error: { code?: string; message?: string } | null;
  }>['then'];
}

/**
 * Loads `pavia_plant_daily_readings` for BPEMS-F-002 accomplishment reports with graceful
 * fallback when migration 047 columns (`clarifier_desludging`) or table are absent.
 * Returns `{ data, error }` so callers can surface genuine runtime/RLS/network errors.
 */
export async function fetchPaviaReadingsForReport<T = Record<string, unknown>>(
  client: { from: (table: 'pavia_plant_daily_readings') => unknown },
  opts: {
    orgId: string;
    readingDate: string;
    readingDates?: readonly string[];
    operatorId?: string | null;
    userId?: string | null;
    matchBy: 'operator' | 'own';
  },
): Promise<{ data: T[]; error: string | null }> {
  const filterOr =
    opts.matchBy === 'own'
      ? buildOwnPaviaReadingOrFilter(opts.userId, opts.operatorId)
      : null;

  if (opts.matchBy === 'operator' && !opts.operatorId) return { data: [], error: null };
  if (opts.matchBy === 'own' && !filterOr) return { data: [], error: null };

  const uniqueDates = Array.from(
    new Set((opts.readingDates?.length ? opts.readingDates : [opts.readingDate]).filter(Boolean)),
  );
  if (!uniqueDates.length) return { data: [], error: null };

  const runSelect = async (cols: string) => {
    const tbl = client.from('pavia_plant_daily_readings') as {
      select: (c: string) => PaviaReadingReportQueryChain;
    };
    let q = tbl.select(cols).eq('organization_id', opts.orgId);
    q =
      uniqueDates.length === 1
        ? q.eq('reading_date', uniqueDates[0])
        : q.in('reading_date', uniqueDates);
    if (opts.matchBy === 'operator' && opts.operatorId) {
      q = q.eq('logged_by_operator_id', opts.operatorId);
    } else if (filterOr) {
      q = q.or(filterOr);
    }
    return q;
  };

  try {
    let res = await runSelect(PAVIA_READING_REPORT_COLUMNS);
    if (
      res.error &&
      /42703|PGRST204|clarifier_desludging/i.test(`${res.error.code ?? ''} ${res.error.message ?? ''}`)
    ) {
      res = await runSelect(PAVIA_READING_REPORT_COLUMNS_LEGACY);
    }
    if (res.error) {
      if (/42P01|PGRST205|does not exist|Could not find the table/i.test(`${res.error.code ?? ''} ${res.error.message ?? ''}`)) {
        return { data: [], error: null };
      }
      return { data: [], error: res.error.message || 'Failed to load Pavia Plant daily readings.' };
    }
    return { data: Array.isArray(res.data) ? (res.data as T[]) : [], error: null };
  } catch (err: unknown) {
    return {
      data: [],
      error: err instanceof Error ? err.message : 'Failed to load Pavia Plant daily readings.',
    };
  }
}
