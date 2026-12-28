import { supabaseBrowser } from '@/lib/supabase/client';

export type LateLog = { id: string; payload: Record<string, unknown> };

export async function pendingLateLogs() {
  const res = await supabaseBrowser().from('late_log_requests')
    .select('id, payload, created_at').eq('status', 'pending').order('created_at').limit(50);
  return { rows: (res.data ?? []) as LateLog[], error: res.error?.message ?? '' };
}

export async function decideLateLog(id: string, approve: boolean): Promise<string> {
  const res = await supabaseBrowser().rpc('decide_late_log', { p_id: id, p_approve: approve });
  return res.error?.message ?? '';
}
