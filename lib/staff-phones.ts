/**
 * Helpers for loading staff phone numbers via the role-gated `list_staff_phone_numbers()` RPC
 * (migration 071) so active `viewer` accounts never receive staff phone numbers.
 *
 * Pure map/merge helpers use zero `@/` imports so Node's native test runner executes them directly.
 */

export interface StaffPhoneRow {
  entity_type: 'operator' | 'user_profile' | string;
  entity_id: string;
  phone_number: string | null;
}

export interface StaffPhoneMaps {
  operatorPhones: Map<string, string>;
  userProfilePhones: Map<string, string>;
}

export function canViewStaffPhones(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'scheduler' || role === 'manager' || role === 'operator';
}

export function buildStaffPhoneMaps(rows: readonly StaffPhoneRow[] | null | undefined): StaffPhoneMaps {
  const operatorPhones = new Map<string, string>();
  const userProfilePhones = new Map<string, string>();
  for (const r of rows ?? []) {
    const phone = typeof r.phone_number === 'string' ? r.phone_number.trim() : '';
    if (!phone || !r.entity_id) continue;
    if (r.entity_type === 'operator') operatorPhones.set(r.entity_id, phone);
    else if (r.entity_type === 'user_profile') userProfilePhones.set(r.entity_id, phone);
  }
  return { operatorPhones, userProfilePhones };
}

export function attachPhoneNumbers<T extends { id: string }>(
  rows: readonly T[],
  phoneMap: ReadonlyMap<string, string>,
  allowPhones: boolean,
): Array<T & { phone_number: string | null }> {
  return rows.map((row) => ({
    ...row,
    phone_number: allowPhones ? (phoneMap.get(row.id) ?? null) : null,
  }));
}

export function isMissingStaffPhonesRpcError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  return /list_staff_phone_numbers|PGRST202|42883/i.test(`${err.code ?? ''} ${err.message ?? ''}`);
}

interface RpcCapableClient {
  rpc: (
    fn: 'list_staff_phone_numbers',
  ) => PromiseLike<{ data: unknown; error: { code?: string; message: string } | null }>;
}

/**
 * Fetches staff phone numbers for active non-viewer roles via `list_staff_phone_numbers()`.
 * Returns empty maps immediately for `viewer` (and reports `rpcAvailable: false` when migration 071 is not yet applied).
 */
export async function fetchStaffPhoneMaps(
  sb: RpcCapableClient,
  role: string | null | undefined,
): Promise<StaffPhoneMaps & { rpcAvailable: boolean; error: string | null }> {
  if (!canViewStaffPhones(role)) {
    return {
      operatorPhones: new Map(),
      userProfilePhones: new Map(),
      rpcAvailable: true,
      error: null,
    };
  }
  const { data, error } = await sb.rpc('list_staff_phone_numbers');
  if (error) {
    return {
      operatorPhones: new Map(),
      userProfilePhones: new Map(),
      rpcAvailable: !isMissingStaffPhonesRpcError(error),
      error: error.message,
    };
  }
  const maps = buildStaffPhoneMaps(Array.isArray(data) ? (data as StaffPhoneRow[]) : []);
  return { ...maps, rpcAvailable: true, error: null };
}
