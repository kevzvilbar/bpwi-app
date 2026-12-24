'use client';

import { resolvePushUiState, urlBase64ToUint8Array, type PushUiState } from '@/lib/push/client-support';

const VAPID_PUBLIC_KEY = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '').trim();

function hasPushApis(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!hasPushApis()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function getPushState(): Promise<PushUiState> {
  if (typeof window === 'undefined') return 'unsupported';
  const ua = navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const hasApis = hasPushApis();
  return resolvePushUiState({
    vapidKey: VAPID_PUBLIC_KEY,
    hasApis,
    isIos,
    isStandalone,
    permission: hasApis ? Notification.permission : 'default',
    subscribed: hasApis ? Boolean(await currentSubscription()) : false,
  });
}

export async function enablePush(): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!hasPushApis() || !VAPID_PUBLIC_KEY) return { ok: false, error: 'Push alerts are not available on this device.' };
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return { ok: false, error: 'Notifications were not allowed in the browser.' };
    const reg = await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) }));
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub.toJSON() }),
    });
    if (!res.ok) {
      await sub.unsubscribe().catch(() => false);
      return { ok: false, error: 'Could not register this device. Please try again.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not turn on alerts on this device.' };
  }
}

export async function disablePush(): Promise<{ ok: boolean }> {
  try {
    const sub = await currentSubscription();
    if (!sub) return { ok: true };
    const endpoint = sub.endpoint;
    // Unsubscribe first: it stops delivery to this device even if the server call fails.
    await sub.unsubscribe();
    await fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    });
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
