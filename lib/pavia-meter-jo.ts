import type { JobOrderRow } from './activity-types.ts';
import { isOpenJobOrderStatus } from './job-order-reopen.ts';
import type { PaviaPlantConfigRow } from './pavia-plant-ops.ts';
import {
  PAVIA_METER_REMARK_STATUS_LABELS,
  resolvePaviaMeterShortLabel,
  type PaviaMeterRemarkRow,
} from './pavia-meter-remarks.ts';

const METER_JO_TAG_RE = /\[Meter:\s*([^\]]+)\]/i;

export function formatMeterJoTag(meterKey: string): string {
  return `[Meter: ${meterKey}]`;
}

export function extractMeterKeyFromJobOrder(jo: Pick<JobOrderRow, 'description'>): string | null {
  const m = jo.description?.match(METER_JO_TAG_RE);
  return m?.[1]?.trim() || null;
}

/**
 * Maps each Pavia Plant meter key to its newest open (`pending` | `in_progress` | `submitted`)
 * non-sample `plant_meter_repair` Job Order so remarks never spawn duplicate JOs.
 */
export function buildOpenJoByMeterMap(jobOrders: readonly JobOrderRow[]): Map<string, JobOrderRow> {
  const byMeter = new Map<string, JobOrderRow>();
  for (const jo of jobOrders) {
    if (jo.is_sample || jo.activity_type !== 'plant_meter_repair' || !isOpenJobOrderStatus(jo.status)) continue;
    const key = extractMeterKeyFromJobOrder(jo);
    if (key && !byMeter.has(key)) byMeter.set(key, jo);
  }
  return byMeter;
}

export function buildPaviaMeterJoDefaults(
  remark: PaviaMeterRemarkRow,
  plantConfig?: Partial<PaviaPlantConfigRow> | null,
  areas?: readonly { id: string; code: string }[],
): {
  title: string;
  priority: 'low' | 'medium' | 'high';
  areaCodeId: string | null;
  siteOrWell: string;
  description: string;
} {
  const meterLabel = resolvePaviaMeterShortLabel(remark.meter_key, plantConfig as PaviaPlantConfigRow | null);
  const statusLabel = PAVIA_METER_REMARK_STATUS_LABELS[remark.status];
  const note = remark.note?.trim();
  const tag = formatMeterJoTag(remark.meter_key);
  return {
    title: `Meter Repair: ${meterLabel} (${statusLabel})`,
    priority: remark.status === 'damaged' ? 'high' : 'medium',
    areaCodeId: areas?.find((a) => a.code === 'PL')?.id ?? null,
    siteOrWell: 'Pavia Plant',
    description: note ? `${note}\n${tag}` : tag,
  };
}

export function formatMeterJoStatusLabel(status: JobOrderRow['status']): string {
  if (status === 'pending') return 'Pending';
  if (status === 'in_progress') return 'In Progress';
  if (status === 'submitted') return 'For Verification';
  if (status === 'completed') return 'Completed';
  return 'Cancelled';
}
