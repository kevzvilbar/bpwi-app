import * as webpushNs from 'web-push';
import type { PushSender } from './deliver.ts';

// web-push is CommonJS; bundlers expose it either as the namespace or under `default`.
const webpushModule = webpushNs as typeof webpushNs & { default?: typeof webpushNs };
const webpush: typeof webpushNs = webpushModule.default ?? webpushModule;

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** Reads VAPID settings; returns null when push is not configured (so the feature stays off, not broken). */
export function readVapidConfig(env: NodeJS.ProcessEnv = process.env): VapidConfig | null {
  const publicKey = (env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? '').trim();
  const privateKey = (env.VAPID_PRIVATE_KEY ?? '').trim();
  const subject = (env.VAPID_SUBJECT ?? '').trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export function createWebPushSender(cfg: VapidConfig): PushSender {
  webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
  return async (sub, payloadJson) => {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      payloadJson,
      { TTL: 60 * 60 * 12, urgency: 'high' },
    );
  };
}
