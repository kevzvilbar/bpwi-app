import type { SupabaseClient } from '@supabase/supabase-js';
import { buildPushPayload, isGoneStatus, type NotificationRecord, type PushSubscriptionRow } from './payload.ts';

/** Sends one encrypted push; must throw an error carrying `statusCode` when the push service rejects it. */
export type PushSender = (sub: PushSubscriptionRow, payloadJson: string) => Promise<void>;

export interface DeliveryResult {
  sent: number;
  removed: number;
  failed: number;
}

/** After this many consecutive failures (not 404/410) a subscription is dropped to stop retrying a dead device. */
export const MAX_CONSECUTIVE_FAILURES = 5;

/**
 * Pushes one notification to every device the recipient enabled alerts on, and keeps the
 * `push_subscriptions` table tidy (expired devices removed, success/failure recorded).
 * `db` must be a service-role client.
 */
export async function deliverNotification(
  db: SupabaseClient,
  record: NotificationRecord,
  send: PushSender,
  now: () => Date = () => new Date(),
): Promise<DeliveryResult> {
  const { data, error } = await db
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, failure_count')
    .eq('user_id', record.user_id);
  if (error || !data?.length) return { sent: 0, removed: 0, failed: 0 };

  const payloadJson = JSON.stringify(buildPushPayload(record));
  const result: DeliveryResult = { sent: 0, removed: 0, failed: 0 };

  await Promise.all(
    (data as PushSubscriptionRow[]).map(async (sub) => {
      try {
        await send(sub, payloadJson);
        result.sent += 1;
        await db
          .from('push_subscriptions')
          .update({ last_success_at: now().toISOString(), failure_count: 0 })
          .eq('id', sub.id);
      } catch (err) {
        const status = (err as { statusCode?: number } | null)?.statusCode;
        const failures = sub.failure_count + 1;
        if (isGoneStatus(status) || failures >= MAX_CONSECUTIVE_FAILURES) {
          result.removed += 1;
          await db.from('push_subscriptions').delete().eq('id', sub.id);
        } else {
          result.failed += 1;
          await db
            .from('push_subscriptions')
            .update({ last_failure_at: now().toISOString(), failure_count: failures })
            .eq('id', sub.id);
        }
      }
    }),
  );
  return result;
}
