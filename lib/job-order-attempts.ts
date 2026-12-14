import type { DailyActivityRow, JobOrderRow } from './activity-types.ts';
import { EQUIPMENT_REPAIR_ACTIVITY_TYPE } from './activities/equipment-repair.ts';

export const STILL_DOWN_STATUS_VALUE = 'Still Down / Needs Parts';

export interface JobOrderAttemptSummary {
  jo: JobOrderRow;
  attempts: DailyActivityRow[];
  attemptCount: number;
  totalMinutes: number;
  latestStatusAfterRepair: string | null;
  isStillDown: boolean;
  latestEquipmentName: string | null;
}

export function shouldKeepJobOrderOpenByDefault(
  activityType: string,
  statusAfterRepair: string | null | undefined,
): boolean {
  return activityType === EQUIPMENT_REPAIR_ACTIVITY_TYPE && statusAfterRepair === STILL_DOWN_STATUS_VALUE;
}

export function computeAttemptDurationMinutes(
  act: Pick<DailyActivityRow, 'started_at' | 'completed_at'>,
): number {
  if (!act.started_at || !act.completed_at) return 0;
  const startMs = new Date(act.started_at).getTime();
  const endMs = new Date(act.completed_at).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  const mins = Math.round((endMs - startMs) / 60_000);
  return mins > 0 && mins <= 1440 ? mins : 0;
}

function attemptTimestampMs(act: Pick<DailyActivityRow, 'completed_at' | 'created_at'>): number {
  const iso = act.completed_at ?? act.created_at;
  const ms = iso ? new Date(iso).getTime() : 0;
  return Number.isFinite(ms) ? ms : 0;
}

export function buildJobOrderAttemptsMap(
  activities: readonly DailyActivityRow[],
): Map<string, DailyActivityRow[]> {
  const map = new Map<string, DailyActivityRow[]>();
  for (const act of activities) {
    if (act.is_sample || !act.job_order_id) continue;
    const list = map.get(act.job_order_id);
    if (list) list.push(act);
    else map.set(act.job_order_id, [act]);
  }
  for (const list of map.values()) {
    list.sort((a, b) => attemptTimestampMs(b) - attemptTimestampMs(a));
  }
  return map;
}

export function summarizeOpenStillDownJobOrders(
  jobOrders: readonly JobOrderRow[],
  activities: readonly DailyActivityRow[],
): JobOrderAttemptSummary[] {
  const attemptsMap = buildJobOrderAttemptsMap(activities);
  const out: JobOrderAttemptSummary[] = [];

  for (const jo of jobOrders) {
    if (jo.is_sample || (jo.status !== 'pending' && jo.status !== 'in_progress')) continue;
    const attempts = attemptsMap.get(jo.id) ?? [];
    if (attempts.length === 0) continue;

    const latest = attempts[0];
    const details = latest.details as Record<string, unknown> | null | undefined;
    const statusAfter =
      typeof details?.statusAfterRepair === 'string' ? details.statusAfterRepair.trim() : null;
    const equipmentName =
      typeof details?.equipmentName === 'string' && details.equipmentName.trim()
        ? details.equipmentName.trim()
        : null;

    if (statusAfter !== STILL_DOWN_STATUS_VALUE) continue;
    const totalMinutes = attempts.reduce((sum, a) => sum + computeAttemptDurationMinutes(a), 0);
    out.push({
      jo,
      attempts,
      attemptCount: attempts.length,
      totalMinutes,
      latestStatusAfterRepair: statusAfter,
      isStillDown: true,
      latestEquipmentName: equipmentName,
    });
  }

  return out;
}

export function formatAttemptDurationLabel(totalMinutes: number): string {
  if (totalMinutes <= 0) return '';
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hrs = Math.floor(totalMinutes / 60);
  const rem = totalMinutes % 60;
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`;
}

export function formatHandoverStillDownLines(
  items: readonly JobOrderAttemptSummary[],
): string[] {
  return items.map((item) => {
    const asset = item.latestEquipmentName ?? item.jo.title;
    const site = item.jo.site_or_well ? ` at ${item.jo.site_or_well}` : '';
    const dur = formatAttemptDurationLabel(item.totalMinutes);
    const meta = `${item.attemptCount} attempt${item.attemptCount === 1 ? '' : 's'}${dur ? `, ${dur}` : ''}`;
    return `[STILL DOWN] ${item.jo.jo_number} · ${asset}${site} (${meta}) — ${item.jo.title}`;
  });
}
