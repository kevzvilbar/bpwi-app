import { getProfile } from '@/lib/profile';
import { manilaNowMinutes, manilaToday } from '@/lib/date';
import { attachPhoneNumbers, canViewStaffPhones, fetchStaffPhoneMaps } from '@/lib/staff-phones';
import CallSheet from '@/components/CallSheet';

export const dynamic = 'force-dynamic';

function addDays(d: string, n: number) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export default async function CallSheetPage() {
  const { sb, role } = await getProfile();
  const today = manilaToday();
  const yesterday = addDays(today, -1);
  const nowMinutes = manilaNowMinutes();
  const allowPhones = canViewStaffPhones(role);

  const [ops, shifts, areas, allAsg, standby, heads, staffPhones] = await Promise.all([
    sb
      .from('operators')
      .select('id, full_name, position, default_station')
      .eq('is_active', true)
      .order('sort_order'),
    sb.from('shift_types').select('id, code, description, start_time, end_time, background_color, text_color, is_off'),
    sb.from('area_codes').select('id, code, name, category'),
    sb
      .from('schedule_assignments')
      .select('operator_id, schedule_date, shift_type_id, area_code_id')
      .in('schedule_date', [today, yesterday]),
    sb.from('standby_assignments').select('operator_id, standby_type').eq('schedule_date', today),
    sb.from('user_profiles').select('id, full_name, job_title').eq('role', 'manager').eq('is_active', true).order('full_name'),
    fetchStaffPhoneMaps(sb, role),
  ]);

  let operatorPhoneMap = staffPhones.operatorPhones;
  let profilePhoneMap = staffPhones.userProfilePhones;
  if (allowPhones && !staffPhones.rpcAvailable) {
    // Graceful fallback only if migration 071 is not yet applied in the connected database.
    const [legacyOps, legacyHeads] = await Promise.all([
      sb.from('operators').select('id, phone_number').eq('is_active', true),
      sb.from('user_profiles').select('id, phone_number').eq('role', 'manager').eq('is_active', true),
    ]);
    operatorPhoneMap = new Map(
      (legacyOps.data ?? [])
        .filter((r) => typeof r.phone_number === 'string' && r.phone_number.trim())
        .map((r) => [r.id, r.phone_number as string]),
    );
    profilePhoneMap = new Map(
      (legacyHeads.data ?? [])
        .filter((r) => typeof r.phone_number === 'string' && r.phone_number.trim())
        .map((r) => [r.id, r.phone_number as string]),
    );
  }

  const asgRows = allAsg.data ?? [];
  const asg = asgRows
    .filter((r) => r.schedule_date === today)
    .map(({ operator_id, shift_type_id, area_code_id }) => ({ operator_id, shift_type_id, area_code_id }));
  const prevAsg = asgRows
    .filter((r) => r.schedule_date === yesterday)
    .map(({ operator_id, shift_type_id, area_code_id }) => ({ operator_id, shift_type_id, area_code_id }));

  const error =
    ops.error?.message ||
    shifts.error?.message ||
    areas.error?.message ||
    allAsg.error?.message ||
    standby.error?.message ||
    (heads.error ? `Could not load management escalation contacts: ${heads.error.message}` : '') ||
    '';

  return (
    <CallSheet
      today={today}
      nowMinutes={nowMinutes}
      operators={attachPhoneNumbers(ops.data ?? [], operatorPhoneMap, allowPhones)}
      shifts={shifts.data ?? []}
      areas={areas.data ?? []}
      assignments={asg}
      yesterdayAssignments={prevAsg}
      standby={standby.data ?? []}
      heads={attachPhoneNumbers(heads.data ?? [], profilePhoneMap, allowPhones)}
      error={error}
    />
  );
}
