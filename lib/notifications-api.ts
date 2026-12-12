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
