/** Pure helpers for the browser-side Web Push opt-in (kept free of DOM globals so they can be unit-tested). */

/** Converts the URL-safe base64 VAPID public key into the bytes `pushManager.subscribe` expects. */
export function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export type PushUiState =
  | 'unconfigured' // no VAPID public key in this deployment
  | 'unsupported' // browser can't do Web Push
  | 'needs-install' // iOS Safari outside an installed web app
  | 'blocked' // user denied notifications in the browser
  | 'off'
  | 'on';

export function resolvePushUiState(input: {
  vapidKey: string;
  hasApis: boolean;
  isIos: boolean;
  isStandalone: boolean;
  permission: 'default' | 'granted' | 'denied';
  subscribed: boolean;
}): PushUiState {
  if (!input.vapidKey) return 'unconfigured';
  if (input.isIos && !input.isStandalone) return 'needs-install';
  if (!input.hasApis) return 'unsupported';
  if (input.permission === 'denied') return 'blocked';
  return input.permission === 'granted' && input.subscribed ? 'on' : 'off';
}
