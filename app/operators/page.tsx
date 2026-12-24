import { LoadWarning } from '@/components/LoadWarning';
import { getProfile } from '@/lib/profile';
import { attachPhoneNumbers, canViewStaffPhones, fetchStaffPhoneMaps } from '@/lib/staff-phones';
import Setup from '@/components/Setup';
import type { Person } from '@/components/DepartmentHeads';
import type { SetupUserProfile } from '@/components/SetupUsersAndAudit';

export const dynamic = 'force-dynamic';

export default async function OperatorsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const { sb, user, orgId, isAdmin, role } = await getProfile();
  const allowPhones = canViewStaffPhones(role);

  const [areasPrimary, opsPrimary, shifts, usersRes, grants, holidaysRes, orgPosRes, orgRes, staffPhones] = await Promise.all([
    sb.from('area_codes').select('id, code, name, category, background_color, text_color, sub_sites').order('code'),
    sb.from('operators').select('id, full_name, position, default_station, sort_order, is_active, department_head_id').order('sort_order'),
    sb.from('shift_types').select('id, code, description, start_time, end_time, duration_hours, is_off, background_color, text_color').order('code'),
    isAdmin
      ? sb.from('user_profiles').select('id, full_name, role, is_active, operator_id, job_title, can_approve').order('role').order('full_name')
      : Promise.resolve({ data: [], error: null }),
    isAdmin
      ? sb.from('edit_grants').select('id, user_id, starts_at, ends_at, date_from, date_to, note, revoked_at, created_at').order('starts_at', { ascending: false }).limit(200)
      : Promise.resolve({ data: [], error: null }),
    sb.from('holidays').select('id, holiday_date, name, holiday_type').order('holiday_date'),
    isAdmin
      ? sb.from('org_positions').select('id, title, department_group, tier, holder_user_id, is_vacant').eq('is_active', true).order('sort_order')
      : Promise.resolve({ data: [], error: null }),
    isAdmin
      ? sb.from('organizations').select('allowed_signup_domains').eq('id', orgId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    fetchStaffPhoneMaps(sb, role),
  ]);

  const [areas, ops] = await Promise.all([
    areasPrimary.error
      ? sb.from('area_codes').select('id, code, name, category, background_color, text_color').order('code')
      : Promise.resolve(areasPrimary),
    opsPrimary.error
      ? sb.from('operators').select('id, full_name, position, default_station, sort_order, is_active').order('sort_order')
      : Promise.resolve(opsPrimary),
  ]);

  let operatorPhoneMap = staffPhones.operatorPhones;
  let profilePhoneMap = staffPhones.userProfilePhones;
  if (allowPhones && !staffPhones.rpcAvailable) {
    const [legacyOps, legacyUsers] = await Promise.all([
      sb.from('operators').select('id, phone_number'),
      isAdmin ? sb.from('user_profiles').select('id, phone_number') : Promise.resolve({ data: [], error: null }),
    ]);
    operatorPhoneMap = new Map(
      (legacyOps.data ?? [])
        .filter((r) => typeof r.phone_number === 'string' && r.phone_number.trim())
        .map((r) => [r.id, r.phone_number as string]),
    );
    profilePhoneMap = new Map(
      (legacyUsers.data ?? [])
        .filter((r) => typeof r.phone_number === 'string' && r.phone_number.trim())
        .map((r) => [r.id, r.phone_number as string]),
    );
  }

  const rawUsers = attachPhoneNumbers(
    (usersRes.data ?? []) as Array<Omit<SetupUserProfile & Person, 'phone_number'>>,
    profilePhoneMap,
    allowPhones,
  ) as Array<SetupUserProfile & Person>;
  const peopleByName = [...rawUsers].sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''));
  const allowedSignupDomains =
    orgRes.error || !orgRes.data || !Array.isArray(orgRes.data.allowed_signup_domains)
      ? []
      : (orgRes.data.allowed_signup_domains as string[]);

  return (
    <>
      <LoadWarning
        results={[
          ['org positions', orgPosRes.error],
          ['allowed sign-up domains', orgRes.error],
        ]}
      />
      <Setup
        initialTab={isAdmin && tab === 'users' ? 'users' : 'operators'}
        operators={attachPhoneNumbers(ops.data ?? [], operatorPhoneMap, allowPhones)}
        shifts={shifts.data ?? []}
        areas={areas.data ?? []}
        users={rawUsers}
        people={peopleByName}
        grants={grants.data ?? []}
        holidays={holidaysRes.error ? [] : (holidaysRes.data ?? [])}
        holidaysError={holidaysRes.error?.message ?? ''}
        orgPositions={orgPosRes.error ? [] : (orgPosRes.data ?? [])}
        headsError={usersRes.error?.message ?? grants.error?.message ?? ''}
        orgId={orgId}
        currentUserId={user?.id ?? ''}
        isAdmin={isAdmin}
        allowedSignupDomains={allowedSignupDomains}
        signupDomainsLoadFailed={isAdmin && (Boolean(orgRes.error) || !orgRes.data)}
        error={ops.error?.message ?? shifts.error?.message ?? areas.error?.message ?? usersRes.error?.message ?? ''}
      />
    </>
  );
}
