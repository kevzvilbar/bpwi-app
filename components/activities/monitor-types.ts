import type { Dispatch, SetStateAction } from 'react';
import type { FacilityStatus } from '@/lib/facility-outage';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';
import type { RouteBaseRow } from '@/lib/route-bases';
import type { DailyActivityRow, JobOrderRow, ShiftHandoverRow } from '@/lib/activity-types';
import type { ActivitiesTabId } from '@/lib/navigation';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';
import type { PrintPreviewMode } from '@/components/ActivityFeedCard';
import type { SparklinePoint } from '@/lib/sparklines';
import type {
  ComplianceActivityInput,
  ComplianceReportInput,
  ComplianceUserLinkInput,
} from '@/lib/accomplishment-compliance';

export type MonOp = { id: string; full_name: string; position: string | null; phone_number: string | null; default_station: string | null };
export type MonShift = { id: string; code: string; description: string | null; duration_hours: number; start_time: string | null; end_time: string | null; background_color: string; text_color: string; is_off: boolean };
export type MonArea = { id: string; code: string; name: string | null; category: string; background_color: string; text_color: string; sub_sites?: string[] };
export type MonAsg = { operator_id: string; schedule_date: string; shift_type_id: string | null; area_code_id: string | null };
export type MonStandby = { operator_id: string; standby_type: string };
export type MonPm = { id: string; activity_type: string; title: string; scheduled_date: string; completed_at: string | null; status: string; assigned_operator_ids: string[]; completed_by_operator_ids?: string[] | null };

export type PrintPreviewState = {
  mode: PrintPreviewMode;
  activity?: DailyActivityRow | null;
  jobOrder?: JobOrderRow | null;
};

export type VerifyUndoToastState = {
  label: string;
  prior: Array<{
    id: string;
    status: DailyActivityRow['status'];
    verified_by: string | null;
    verified_at: string | null;
    review_note: string | null;
    verified_signature_data?: string | null;
  }>;
};

export type ActivitiesMonitorProps = {
  date: string;
  today: string;
  initialTab?: ActivitiesTabId;
  unassignedWork?: import('@/lib/ongoing-work').UnassignedWork[];
  initialLog?: string;
  initialOpId?: string;
  openPressure?: boolean;
  orgId: string;
  orgName: string;
  userId: string;
  role: string;
  operatorId: string | null;
  userSignatureData?: string | null;
  canLogActivity: boolean;
  canLogSampleActivity?: boolean;
  canDispatchJobOrders: boolean;
  canVerifyActivity: boolean;
  isAdmin: boolean;
  operators: MonOp[];
  profiles?: ActivityProfileLookup[];
  userLinks?: ComplianceUserLinkInput[];
  dailyReports?: ComplianceReportInput[];
  complianceAssignments?: MonAsg[];
  adjacentComplianceActivities?: ComplianceActivityInput[];
  nowManilaMinutes?: number;
  shifts: MonShift[];
  areas: MonArea[];
  assignments: MonAsg[];
  standby: MonStandby[];
  pmTasks: MonPm[];
  activities: DailyActivityRow[];
  /** Flagged + resubmitted logs from the last 14 days (any day), for the review banner. */
  reviewQueue?: DailyActivityRow[];
  jobOrders: JobOrderRow[];
  handovers: ShiftHandoverRow[];
  pmLocations?: PmLocationRow[];
  gensets?: GensetRow[];
  routeBases?: RouteBaseRow[];
  routeBasesTableReady?: boolean;
  canManagePmLocations?: boolean;
  paviaTodayReadingLogged?: boolean | null;
  loadWarning?: string;
  facilityStatuses?: FacilityStatus[];
  trends?: {
    activitiesDaily?: SparklinePoint[];
    plantDistDaily?: SparklinePoint[];
  };
  schemaWarning: string;
};

export function applyRealtimeRecord<T extends { id: string }>(
  setList: Dispatch<SetStateAction<T[]>>,
  payload: { eventType: string; old: Record<string, unknown>; new: Record<string, unknown> },
  acceptNew?: (rec: T) => boolean,
): void {
  const rawRec: unknown = payload.eventType === 'DELETE' ? payload.old : payload.new;
  const rec = rawRec as T;
  if (!rec?.id) return;
  if (payload.eventType === 'DELETE') {
    setList((prev) => prev.filter((x) => x.id !== rec.id));
    return;
  }
  if (acceptNew && !acceptNew(rec)) return;
  setList((prev) => (prev.some((x) => x.id === rec.id) ? prev.map((x) => (x.id === rec.id ? rec : x)) : [rec, ...prev]));
}
