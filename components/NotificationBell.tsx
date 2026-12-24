'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { shouldRefreshNotifications } from '@/lib/notification-helpers';
import { fetchRecentNotifications, fetchUnreadNotificationsCount, markNotificationRead, markNotificationsReadBatch, syncMyAccomplishmentReminders } from '@/lib/browser/notifications-api';
import { type NotificationRow } from '@/lib/notifications-api';
import { disablePush, enablePush, getPushState } from '@/lib/browser/push';
import type { PushUiState } from '@/lib/push/client-support';

const COUNT_COOLDOWN_MS = 180_000;
const ITEMS_COOLDOWN_MS = 60_000;
const REMINDER_SYNC_COOLDOWN_MS = 15 * 60_000;

export default function NotificationBell({ hasUser }: { hasUser: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState('');
  const [pushState, setPushState] = useState<PushUiState>('unconfigured');
  const [pushBusy, setPushBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const lastCountFetchRef = useRef<number>(0);
  const lastItemsFetchRef = useRef<number>(0);
  const lastReminderSyncRef = useRef<number>(0);
  const itemsLoadedRef = useRef<boolean>(false);

  const maybeSyncReminders = useCallback(async () => {
    if (!hasUser) return;
    const now = Date.now();
    if (lastReminderSyncRef.current > 0 && now - lastReminderSyncRef.current < REMINDER_SYNC_COOLDOWN_MS) {
      return;
    }
    lastReminderSyncRef.current = now;
    await syncMyAccomplishmentReminders();
  }, [hasUser]);

  const loadUnreadCount = useCallback(async () => {
    if (!hasUser) return;
    lastCountFetchRef.current = Date.now();
    await maybeSyncReminders();
    const count = await fetchUnreadNotificationsCount();
    if (count !== null) {
      setUnreadCount(count);
    }
  }, [hasUser, maybeSyncReminders]);

  const loadNotifications = useCallback(async (force = false) => {
    if (!hasUser) return;
    const now = Date.now();
    const reminderDue =
      lastReminderSyncRef.current === 0 || now - lastReminderSyncRef.current >= REMINDER_SYNC_COOLDOWN_MS;
    if (!force && !reminderDue && itemsLoadedRef.current && now - lastItemsFetchRef.current < ITEMS_COOLDOWN_MS) {
      return;
    }
    setActionError('');
    setLoading(true);
    if (reminderDue) {
      await maybeSyncReminders();
    }
    const rows = await fetchRecentNotifications(20);
    setLoading(false);
    if (rows) {
      itemsLoadedRef.current = true;
      lastItemsFetchRef.current = Date.now();
      lastCountFetchRef.current = lastItemsFetchRef.current;
      setItems(rows);
      if (rows.length < 20) {
        setUnreadCount(rows.filter((n) => !n.is_read).length);
      } else {
        void loadUnreadCount();
      }
    }
  }, [hasUser, loadUnreadCount, maybeSyncReminders]);

  useEffect(() => {
    if (!hasUser) return;
    void loadUnreadCount();
    const maybeRefreshCount = () => {
      const visible = typeof document === 'undefined' || document.visibilityState === 'visible';
      if (shouldRefreshNotifications(lastCountFetchRef.current, Date.now(), COUNT_COOLDOWN_MS, visible)) {
        void loadUnreadCount();
      }
    };
    window.addEventListener('focus', maybeRefreshCount);
    document.addEventListener('visibilitychange', maybeRefreshCount);
    return () => {
      window.removeEventListener('focus', maybeRefreshCount);
      document.removeEventListener('visibilitychange', maybeRefreshCount);
    };
  }, [hasUser, loadUnreadCount]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !hasUser) return;
    void getPushState().then(setPushState);
  }, [open, hasUser]);

  if (!hasUser) return null;

  async function markRead(n: NotificationRow) {
    setActionError('');
    if (!n.is_read) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
      const { ok } = await markNotificationRead(n.id);
      if (!ok) {
        setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: false } : x)));
        setUnreadCount((c) => c + 1);
        setActionError('Could not mark notification as read. Please try again.');
        if (!n.href) return;
      }
    }
    setOpen(false);
    if (n.href) router.push(n.href);
  }

  async function togglePush() {
    setPushBusy(true);
    setActionError('');
    if (pushState === 'on') {
      await disablePush();
    } else {
      const res = await enablePush();
      if (!res.ok && res.error) setActionError(res.error);
    }
    setPushState(await getPushState());
    setPushBusy(false);
  }

  async function markAllRead() {
    const unreadIds = items.filter((n) => !n.is_read).map((n) => n.id);
    if (!unreadIds.length) return;
    setActionError('');
    const unreadSet = new Set(unreadIds);
    setItems((prev) => prev.map((x) => (unreadSet.has(x.id) ? { ...x, is_read: true } : x)));
    setUnreadCount((c) => Math.max(0, c - unreadIds.length));
    const { ok } = await markNotificationsReadBatch(unreadIds);
    if (!ok) {
      setItems((prev) => prev.map((x) => (unreadSet.has(x.id) ? { ...x, is_read: false } : x)));
      setUnreadCount((c) => c + unreadIds.length);
      setActionError('Could not mark all notifications as read. Please try again.');
    }
  }

  return (
    <div ref={boxRef} className="notif-wrap">
      <button
        type="button"
        className="btn notif-btn"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void loadNotifications();
        }}
        aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        aria-haspopup="true"
        title="Notifications"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span className="notif-count-badge">{unreadCount > 9 ? '9+' : unreadCount}</span>
        )}
      </button>

      {open && (
        <div className="card notif-dropdown">
          <div className="notif-header">
            <strong className="text-sm">Notifications</strong>
            {unreadCount > 0 && (
              <button type="button" className="btn btn-xs notif-mark-all" onClick={() => void markAllRead()}>
                Mark all read
              </button>
            )}
          </div>

          {pushState !== 'unconfigured' && pushState !== 'unsupported' && (
            <div className="row-between-wrap u-gap-8px">
              {pushState === 'needs-install' ? (
                <span className="text-secondary-xs">
                  To get alerts when the app is closed, add BPWI Ops to your Home Screen (Share → Add to Home Screen), then open it from there.
                </span>
              ) : pushState === 'blocked' ? (
                <span className="text-secondary-xs">
                  Alerts are blocked for this site. Allow notifications in your browser settings to turn them on.
                </span>
              ) : (
                <>
                  <span className="text-secondary-xs">
                    {pushState === 'on' ? 'Alerts are on for this device.' : 'Get alerts on this device even when the app is closed.'}
                  </span>
                  <button type="button" className="btn btn-xs" disabled={pushBusy} onClick={() => void togglePush()}>
                    {pushBusy ? '…' : pushState === 'on' ? 'Turn off' : 'Turn on'}
                  </button>
                </>
              )}
            </div>
          )}

          {actionError && (
            <div className="text-danger-sm u-padding-4px-6px" role="alert">
              {actionError}
            </div>
          )}

          {loading && items.length === 0 ? (
            <div className="notif-empty">Loading…</div>
          ) : items.length === 0 ? (
            <div className="notif-empty">No notifications yet.</div>
          ) : (
            items.map((n) => {
              const isReminder = n.kind === 'report_reminder' || n.kind === 'report_reminder_nudge';
              return (
                <button
                  key={n.id}
                  type="button"
                  className={`notif-row${n.is_read ? '' : ' is-unread'}${isReminder ? ' notif-row-reminder' : ''}`}
                  onClick={() => void markRead(n)}
                >
                  <div className="notif-row-head">
                    <span className={`notif-row-title${n.is_read ? '' : ' is-unread'}`}>{n.title}</span>
                    {!n.is_read && <span className="notif-dot" />}
                  </div>
                  {n.body && <span className="notif-row-body">{n.body}</span>}
                  <span className="notif-row-time">
                    {isReminder && (
                      <span className="notif-reminder-cue">
                        {n.kind === 'report_reminder_nudge' ? 'Supervisor reminder' : 'Post-shift reminder'} ·{' '}
                      </span>
                    )}
                    {new Date(n.created_at).toLocaleString('en-PH', {
                      timeZone: 'Asia/Manila',
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
