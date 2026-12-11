import { timingSafeEqual } from 'node:crypto';

/** Constant-time check for `Authorization: Bearer <secret>` headers on cron routes. */
export function isAuthorizedBearer(header: string, secret: string): boolean {
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8');
  const provided = Buffer.from(header, 'utf8');
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
