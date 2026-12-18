import { NextResponse } from 'next/server';
import { parseAccomplishmentNudgeBody } from '@/lib/api-schemas';
import { getProfile } from '@/lib/profile';

export const dynamic = 'force-dynamic';

/**
 * Check reminder access before parsing the request. Postgres rechecks access, organization,
 * submission status, and the four-hour cooldown.
 */
export async function POST(req: Request) {
  const profile = await getProfile();
  if (!profile.user || !profile.orgId) {
    return NextResponse.json({ ok: false, error: 'Authentication required' }, { status: 401 });
  }

  if (!profile.canSendAccomplishmentNudge) {
    return NextResponse.json(
      { ok: false, error: 'You do not have permission to send report reminders.' },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsed = parseAccomplishmentNudgeBody(body);
  if (!parsed.ok) {
    return NextResponse.json(
      { ok: false, error: parsed.error },
      { status: 400 },
    );
  }

  const { targetUserId, reportDate, shiftTypeId, note } = parsed.data;
  const { data, error } = await profile.sb.rpc('send_accomplishment_nudge', {
    p_target_user_id: targetUserId,
    p_report_date: reportDate,
    p_shift_type_id: shiftTypeId,
    p_note: note,
  });

  if (error) {
    const isMissingMigration =
      error.code === 'PGRST202' || error.code === '42883';
    if (isMissingMigration) {
      return NextResponse.json(
        { ok: false, error: 'Database migration 078 is required before sending reminders.' },
        { status: 503 },
      );
    }
    if (error.code === '42501') {
      return NextResponse.json(
        { ok: false, error: 'You do not have permission to send report reminders.' },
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
