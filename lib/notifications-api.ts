import type { SupabaseClient } from '@supabase/supabase-js';

export type NotificationsApiClientFactory = () => SupabaseClient;

export interface NotificationRow {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string | null;
  is_read: boolean;
  created_at: string;
}

export interface AccomplishmentNudgeResult {
  ok: boolean;
  reason?: 'already_submitted' | 'cooldown' | 'error';
  error?: string;
  sentAt?: string;
}

export async function fetchUnreadNotificationsCount(
  getClient: NotificationsApiClientFactory,
): Promise<number | null> {
  const { count, error } = await getClient()
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('is_read', false);
  if (!error && typeof count === 'number') {
    return count;
  }
  return null;
}

export async function fetchRecentNotifications(
  getClient: NotificationsApiClientFactory,
  limit = 20,
): Promise<NotificationRow[] | null> {
  const { data, error } = await getClient()
    .from('notifications')
    .select('id, kind, title, body, href, is_read, created_at')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (!error && data) {
    return data as NotificationRow[];
  }
  return null;
}

export async function markNotificationRead(
  getClient: NotificationsApiClientFactory,
  id: string,
): Promise<{ ok: boolean }> {
  try {
    const { error } = await getClient().from('notifications').update({ is_read: true }).eq('id', id);
    return { ok: !error };
  } catch {
    return { ok: false };
  }
}

export async function markNotificationsReadBatch(
  getClient: NotificationsApiClientFactory,
  ids: string[],
): Promise<{ ok: boolean }> {
  try {
    const { error } = await getClient().from('notifications').update({ is_read: true }).in('id', ids);
    return { ok: !error };
  } catch {
    return { ok: false };
  }
}

/**
 * Lazily evaluates the signed-in user's own real logs (past the 90-minute post-shift grace window)
 * and creates idempotent missing/draft accomplishment reminders. Safe to call even before migration 078.
 */
export async function syncMyAccomplishmentReminders(
  getClient: NotificationsApiClientFactory,
): Promise<{ inserted: number }> {
  try {
    const { data, error } = await getClient().rpc('sync_my_accomplishment_reminders');
    if (error) return { inserted: 0 };
    return { inserted: typeof data === 'number' && Number.isFinite(data) ? data : 0 };
  } catch {
    return { inserted: 0 };
  }
}

/** Sends a supervisor manual reminder notification via the authenticated API route. */
export async function sendAccomplishmentNudge(payload: {
  targetUserId: string;
  reportDate: string;
  shiftTypeId?: string | null;
  note?: string | null;
}): Promise<AccomplishmentNudgeResult> {
  try {
    const res = await fetch('/api/reports/nudge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      reason?: 'already_submitted' | 'cooldown';
      error?: string;
      sentAt?: string;
    };
    if (res.ok && json.ok) {
      return { ok: true, sentAt: json.sentAt };
    }
    return {
      ok: false,
      reason: json.reason ?? 'error',
      error: json.error ?? 'Could not send reminder.',
    };
  } catch {
    return { ok: false, reason: 'error', error: 'Network error while sending reminder.' };
  }
}
