import { expect, it, vi } from 'vitest';
import { POST } from '@/app/api/reports/nudge/route';
import { computePermissions } from '@/lib/permissions';

const getProfile = vi.hoisted(() => vi.fn());
vi.mock('@/lib/profile', () => ({ getProfile }));

function sendReminder(canApproveFlag: boolean, error: { code: string; message: string } | null = null) {
  const rpc = vi.fn().mockResolvedValue({ data: error ? null : { ok: true }, error });
  const permissions = computePermissions({ role: 'operator', isActive: true, canApproveFlag });
  getProfile.mockResolvedValueOnce({ user: { id: 'operator' }, orgId: 'org', sb: { rpc }, ...permissions });
  const request = new Request('http://localhost/api/reports/nudge', {
    method: 'POST',
    body: JSON.stringify({ targetUserId: '11111111-1111-4111-8111-111111111111', reportDate: '2026-12-10' }),
  });
  return { response: POST(request), rpc, permissions };
}

it('allows delegated approvers to send reminders without granting verification', async () => {
  const { response, rpc, permissions } = sendReminder(true);
  expect(permissions.canVerifyActivity).toBe(false);
  expect((await response).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('send_accomplishment_nudge', expect.any(Object));
});

it('rejects an operator without delegated approval before calling Postgres', async () => {
  const { response, rpc } = sendReminder(false);
  expect((await response).status).toBe(403);
  expect(rpc).not.toHaveBeenCalled();
});

it('preserves a database denial even when the error names the RPC', async () => {
  const { response } = sendReminder(true, { code: '42501', message: 'permission denied for function send_accomplishment_nudge' });
  expect((await response).status).toBe(403);
});
