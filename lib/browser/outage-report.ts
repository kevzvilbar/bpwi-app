import { supabaseBrowser } from '@/lib/supabase/client';
import { manilaToday } from '@/lib/date';
import type { OutageLookup } from '@/lib/outage-report';

type Log = { id: string; details: unknown };

/** Finds the other half of an outage: the restoration of a shutdown, or the shutdown a restoration closed. */
export async function lookUpOutage(log: Log): Promise<OutageLookup> {
  const details = (log.details ?? {}) as Record<string, unknown>;
  const unknown: OutageLookup = { state: 'unknown' };
  try {
    const sb = supabaseBrowser();
    if (details.outageEvent === 'restoration') {
      const id = details.shutdownActivityId;
      if (typeof id !== 'string') return unknown;
      const res = await sb.from('daily_activities').select('completed_at').eq('id', id).maybeSingle();
      return res.data?.completed_at ? { state: 'shutdown-found', at: res.data.completed_at } : unknown;
    }
    const res = await sb.from('daily_activities').select('completed_at')
      .eq('activity_type', 'facility_outage').neq('status', 'draft')
      .eq('details->>shutdownActivityId', log.id).order('completed_at').limit(1);
    const at = res.data?.[0]?.completed_at;
    if (at) return { state: 'restored', at };
    // Row security can hide another crew's restoration, so "no row" alone does not mean ongoing.
    const status = await sb.rpc('facility_status_at', { p_day: manilaToday() });
    const open = status.data?.some((s) => s.activityId === log.id && s.state === 'shutdown');
    return open ? { state: 'ongoing' } : unknown;
  } catch {
    return unknown;
  }
}
