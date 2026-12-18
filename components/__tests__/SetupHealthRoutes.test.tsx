// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET as dailyCheck } from '@/app/api/cron/setup-health/route';
import { GET as adminCheck } from '@/app/api/admin/setup-health/route';

const { rpc, alert } = vi.hoisted(() => ({ rpc: vi.fn(), alert: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc }) }));
vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => ({ url: 'https://db.example.com' }) }));
vi.mock('@/lib/profile', () => ({
  getAuthProfile: () => ({ user: { id: 'admin' }, isAdmin: true, sb: { rpc } }),
}));
vi.mock('@/lib/logger', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/logger')>(),
  logInfo: vi.fn(),
  sendOperationalAlert: alert,
}));

function request() {
  return new Request('https://example.com/api/cron/setup-health', {
    headers: { Authorization: 'Bearer test-cron' },
  });
}

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'test-key');
  vi.stubEnv('CRON_SECRET', 'test-cron');
  vi.stubEnv('OSRM_BASE_URL', 'https://router.example.com');
  vi.stubEnv('ALERT_WEBHOOK_URL', 'https://alerts.example.com/private-token');
  vi.stubEnv('CSP_REPORT_ONLY', 'false');
  vi.stubEnv('ALLOW_MEMORY_RATE_LIMIT_FALLBACK', 'false');
  rpc.mockResolvedValue({ data: { checks: [{ migration: 94, object: 'test', ok: true }] } });
  alert.mockResolvedValue({ delivered: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('distinguishes a clean check from a successful alert delivery', async () => {
  const response = await dailyCheck(request());
  expect(await response.json()).toEqual({ ok: true, issues: [], alertDelivered: null });
  expect(alert).not.toHaveBeenCalled();
});

it('reports a failed probe to both surfaces without forwarding raw errors', async () => {
  rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'sensitive details' } });
  const response = await dailyCheck(request());
  expect(response.status).toBe(500);
  const body = await response.json();
  expect(body.alertDelivered).toBe(true);
  expect(body.issues[0].severity).toBe('error');
  expect(await (await adminCheck()).json()).toEqual({ issues: body.issues });
  expect(JSON.stringify([body, alert.mock.calls])).not.toMatch(/sensitive details|private-token/);
});

it('fails the scheduled check when a configured alert for a warning could not be delivered', async () => {
  vi.stubEnv('CSP_REPORT_ONLY', 'true');
  alert.mockResolvedValue({ delivered: false });
  const response = await dailyCheck(request());
  expect(response.status).toBe(500);
  expect(await response.json()).toMatchObject({ ok: false, alertDelivered: false });
});

it('keeps an unset optional webhook visible without failing the scheduled check', async () => {
  vi.stubEnv('ALERT_WEBHOOK_URL', '');
  alert.mockResolvedValue({ delivered: false });
  const response = await dailyCheck(request());
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    ok: true, issues: [{ severity: 'warn', message: expect.stringContaining('ALERT_WEBHOOK_URL') }],
  });
});
