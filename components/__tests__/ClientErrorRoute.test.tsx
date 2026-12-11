// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const afterMock = vi.fn((task: () => unknown) => void task());
const alertMock = vi.fn(async () => ({ delivered: true }));
const logErrorMock = vi.fn();

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (task: () => unknown) => afterMock(task),
}));
vi.mock('@/lib/logger', () => ({ sendOperationalAlert: alertMock, logError: logErrorMock }));
vi.mock('@/lib/supabase/server', () => ({
  supabaseServer: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { organization_id: 'o1', is_active: true } }) }),
      }),
    }),
  }),
}));

const report = (category: string) =>
  new Request('http://localhost/api/telemetry/client-error', {
    method: 'POST',
    body: JSON.stringify({ event: 'offline_sync_failed', category, message: 'boom' }),
  });

describe('POST /api/telemetry/client-error alerting', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends one webhook for a burst, after the response, and logs the rest', async () => {
    const { POST } = await import('@/app/api/telemetry/client-error/route');
    // Varying the client-controlled category must not get around the cooldown.
    for (const category of ['a', 'b', 'c']) expect((await POST(report(category))).status).toBe(204);
    expect(afterMock).toHaveBeenCalledTimes(1);
    expect(alertMock).toHaveBeenCalledTimes(1);
    expect(logErrorMock).toHaveBeenCalledTimes(2);
  });
});
