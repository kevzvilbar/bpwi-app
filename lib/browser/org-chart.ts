import { supabaseBrowser } from '@/lib/supabase/client';
import * as api from '@/lib/org-chart-api';

export function deleteOrgPosition(positionId: string) {
  return api.deleteOrgPosition(supabaseBrowser(), positionId);
}

export function restructureOrgPositions(options: Parameters<typeof api.restructureOrgPositions>[1]) {
  return api.restructureOrgPositions(supabaseBrowser(), options);
}

export function saveOrgPosition(payload: Record<string, unknown>, editingId?: string | null) {
  return api.saveOrgPosition(supabaseBrowser(), payload, editingId);
}

export function updateOrgChartMetaRpc(orgId: string, meta: Record<string, unknown>) {
  return api.updateOrgChartMetaRpc(supabaseBrowser(), orgId, meta);
}
