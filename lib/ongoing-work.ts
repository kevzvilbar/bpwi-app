import type { JobOrderRow } from './activity-types.ts';

export type UnassignedWork = { id: string; activity_date: string; site_or_well: string | null; activity_type: string };
export const REPAIR_TYPES = new Set(['leak_repair', 'meter_repair', 'plant_meter_repair', 'equipment_repair']);

export type WorkOrder = Pick<JobOrderRow, 'id' | 'status' | 'jo_number' | 'title' | 'site_or_well' | 'source_activity_id' | 'assigned_operator_ids'>;

export function activeOrders(orders: readonly WorkOrder[]) {
  return orders.filter(o => o.status === 'in_progress' ||
    (o.source_activity_id && (o.status === 'pending' || o.status === 'submitted')));
}

export function progressLabel(orders: readonly WorkOrder[]) {
  if (orders.some(o => o.status === 'in_progress')) return 'Ongoing · In progress';
  if (orders.some(o => o.status === 'pending')) return 'Ongoing · Follow-up issued';
  if (orders.some(o => o.status === 'submitted')) return 'Awaiting verification';
  if (orders.some(o => o.status === 'completed')) return 'Follow-up completed';
  return '';
}
