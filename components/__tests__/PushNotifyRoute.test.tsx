import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const deliver = vi.fn();
vi.mock('@/lib/push/deliver', () => ({ deliverNotification: (...a: unknown[]) => deliver(...a) }));
vi.mock('@/lib/push/web-push-sender', () => ({
  readVapidConfig: () => (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ? { publicKey: 'p', privateKey: 'k', subject: 'mailto:a@b.c' } : null),
  createWebPushSender: () => async () => {},
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({}) }));

import { POST } from '@/app/api/push/notify/route';

const record = { id: 'n1', user_id: 'u1', kind: 'k', title: 'T', body: 'B', href: '/pm' };
const req = (body: unknown, auth = 'Bearer s3cret') =>
  new Request('http://x/api/push/notify', { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('POST /api/push/notify', () => {
  beforeEach(() => {
    deliver.mockReset().mockResolvedValue({ sent: 1, removed: 0, failed: 0 });
    vi.stubEnv('PUSH_WEBHOOK_SECRET', 's3cret');
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'pub');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'anon');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'service');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('rejects a missing or wrong secret and never delivers', async () => {
    expect((await POST(req({ type: 'INSERT', table: 'notifications', record }, 'Bearer nope'))).status).toBe(401);
    vi.stubEnv('PUSH_WEBHOOK_SECRET', '');
    expect((await POST(req({ type: 'INSERT', table: 'notifications', record }, 'Bearer '))).status).toBe(401);
    expect(deliver).not.toHaveBeenCalled();
  });

  it('is a 503 (feature off, not a crash) when VAPID keys are not configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', '');
    expect((await POST(req({ type: 'INSERT', table: 'notifications', record }))).status).toBe(503);
  });

  it('acknowledges other events without delivering, and delivers notification inserts', async () => {
    const ignored = await POST(req({ type: 'UPDATE', table: 'notifications', record }));
    expect(ignored.status).toBe(200);
    expect(await ignored.json()).toMatchObject({ ignored: true });
    expect(deliver).not.toHaveBeenCalled();

    const ok = await POST(req({ type: 'INSERT', table: 'notifications', record }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, sent: 1 });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver.mock.calls[0][1]).toMatchObject({ id: 'n1', user_id: 'u1' });
  });

  it('returns 400 for a non-JSON body', async () => {
    const r = new Request('http://x', { method: 'POST', headers: { authorization: 'Bearer s3cret' }, body: 'not json' });
    expect((await POST(r)).status).toBe(400);
  });
});
