import type {
  DailyActivityRow,
  LinkedJobOrder,
  LinkedPmTask,
} from '@/lib/activity-types';
import type { ActivitySubmitPayload } from '@/lib/activity-logger-submit';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';

export const MAX_ACTIVITY_PHOTOS = 4;

export type LoggerOperator = { id: string; full_name: string; position: string | null; default_station?: string | null };
export type LoggerArea = { id: string; code: string; name: string | null; category: string; sub_sites?: string[] };
export type LoggerShift = { id: string; code: string; description?: string | null; start_time?: string | null; end_time?: string | null; is_off?: boolean };
export type LoggerAssignment = { operator_id: string; shift_type_id: string | null; area_code_id: string | null };

export type { ActivitySubmitPayload };

export type ActivityLoggerModalProps = {
  open: boolean;
  onClose: () => void;
  onSaved: (
    activity: DailyActivityRow,
    opts?: {
      offline?: boolean;
      tatJustification?: string | null;
      completedByIds?: string[];
      pmUpdateFailed?: boolean;
      linkedWarning?: string;
      keptJobOrderOpen?: boolean;
    },
  ) => void;
  orgId: string;
  userId: string;
  role?: string;
  operatorId: string | null;
  date: string;
  operators: LoggerOperator[];
  areas: LoggerArea[];
  shifts: LoggerShift[];
  assignments: LoggerAssignment[];
  initialActivityType?: string;
  initialSiteOrWell?: string;
  restoring?: import('@/lib/facility-outage').FacilityStatus | null;
  initialPlantMeterKey?: string;
  initialLeadOperatorId?: string | null;
  linkedPmTask?: LinkedPmTask | null;
  pmActivityTypes?: Array<{ code: string; label: string; short_label?: string }>;
  linkedJobOrder?: LinkedJobOrder | null;
  onTimeCorrected?: (date: string) => void;
  editingActivity?: DailyActivityRow | null;
  editingReviewerName?: string | null;
  pmLocations?: PmLocationRow[];
  gensets?: GensetRow[];
  gensetSnapshotAt?: string | null;
  canManagePmLocations?: boolean;
  onPmLocationAdded?: (row: PmLocationRow) => void;
  canLogSample?: boolean;
  sampleOnly?: boolean;
  onQueuedOffline?: (
    payload: ActivitySubmitPayload,
    opts?: { editingId?: string | null; expectedUpdatedAt?: string | null },
  ) => Promise<void> | void;
  userSignatureData?: string | null;
};

export function toManilaHHMM(iso: string | null): string {
  if (!iso) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));
  const hh = parts.find((x) => x.type === 'hour')?.value ?? '';
  const mm = parts.find((x) => x.type === 'minute')?.value ?? '';
  return hh && mm ? `${hh === '24' ? '00' : hh}:${mm}` : '';
}
