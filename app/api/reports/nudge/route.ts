import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getProfile } from '@/lib/profile';

export const dynamic = 'force-dynamic';

const NudgePayloadSchema = z.object({
  targetUserId: z.string().uuid(),
  reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD report date'),
  shiftTypeId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(240).nullable().optional(),
});

/**
 * Authenticated supervisor endpoint to send a manual Accomplishment Report reminder notification
 * to an employee with a missing, draft, or returned report. Authorization, org boundaries,
 * already-submitted checks, and the 4-hour cooldown are enforced both here and in Postgres.
 */
export async function POST(req: Request) {
  const profile = await getProfile();
  if (!profile.user || !profile.orgId) {
    return NextResponse.json({ ok: false, error: 'Authentication required' }, { status: 401 });
  }

  if (!profile.canVerifyActivity) {
    return NextResponse.json(
      { ok: false, error: 'Only supervisors, department heads, or admins can send report reminders.' },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = NudgePayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid reminder request.' },
      { status: 400 },
    );
  }

  const { targetUserId, reportDate, shiftTypeId, note } = parsed.data;
  const { data, error } = await profile.sb.rpc('send_accomplishment_nudge', {
    p_target_user_id: targetUserId,
    p_report_date: reportDate,
    p_shift_type_id: shiftTypeId ?? null,
    p_note: note ?? null,
  });

  if (error) {
    const isMissingMigration =
      error.code === 'PGRST202' || error.code === '42883' || /send_accomplishment_nudge/i.test(error.message ?? '');
    if (isMissingMigration) {
      return NextResponse.json(
        { ok: false, error: 'Database migration 078 is required before sending reminders.' },
        { status: 503 },
      );
    }
    if (error.code === '42501') {
      return NextResponse.json(
        { ok: false, error: 'Only supervisors, department heads, or admins can send report reminders.' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    if (error.code === '22023') {
      return NextResponse.json(
        { ok: false, error: 'Target employee account was not found or is inactive.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    return NextResponse.json(
      { ok: false, error: 'Unable to send reminder right now.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const res = (data ?? {}) as { ok?: boolean; reason?: 'already_submitted' | 'cooldown'; sent_at?: string };
  if (res.ok) {
    return NextResponse.json(
      { ok: true, sentAt: res.sent_at ?? new Date().toISOString() },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (res.reason === 'already_submitted') {
    return NextResponse.json(
      { ok: false, reason: 'already_submitted', error: 'This employee has already submitted their report.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (res.reason === 'cooldown') {
    return NextResponse.json(
      { ok: false, reason: 'cooldown', error: 'Reminder already sent within the last 4 hours.' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(
    { ok: false, error: 'Unable to send reminder.' },
    { status: 400, headers: { 'Cache-Control': 'no-store' } },
  );
}
