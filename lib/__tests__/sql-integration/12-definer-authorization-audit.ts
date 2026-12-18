import assert from 'node:assert/strict';
import type { SqlIntegrationContext } from './context.ts';
import { rolesChecked, usesCallerIdentity, writesData } from './definer-roles.ts';

/**
 * How each SECURITY DEFINER function that `authenticated` can call decides who may use it. A definer function skips
 * row-level security, so its own role check is the only protection: this registry is the review gate.
 *
 *   helper : read-only context lookup (no writes).
 *   self   : acts only on the caller's own data via auth.uid().
 *   roles  : the app roles named in its role checks, exactly. Adding or removing a role changes this list, so the
 *            change has to be made (and reviewed) here too. This is what would have caught the scheduler who could
 *            create real job orders through create_bulk_job_orders.
 */
type Access = { kind: 'helper' } | { kind: 'self' } | { kind: 'roles'; roles: string[]; note?: string };

const ACCESS: Record<string, Access> = {
  activity_media_is_protected: { kind: 'helper' },
  activity_media_is_referenced: { kind: 'helper' },
  current_operator_id: { kind: 'helper' },
  current_org: { kind: 'helper' },
  current_role_name: { kind: 'helper' },
  has_edit_grant: { kind: 'helper' },
  is_approver: { kind: 'helper' },

  save_my_signature: { kind: 'self' },
  sync_my_accomplishment_reminders: { kind: 'self' },

  approve_change_request: { kind: 'roles', roles: ['admin'] },
  assign_user_to_position: { kind: 'roles', roles: ['admin'] },
  consolidate_station_codes_for_org: { kind: 'roles', roles: ['admin'] },
  create_bulk_job_orders: { kind: 'roles', roles: ['admin', 'manager'], note: 'same roles as the job_orders insert policy' },
  generate_accomplishment_reminders: { kind: 'roles', roles: ['admin'] },
  list_staff_phone_numbers: { kind: 'roles', roles: ['viewer'], note: 'denies viewers; every other role may read' },
  merge_pm_location: { kind: 'roles', roles: ['admin'] },
  reject_change_request: { kind: 'roles', roles: ['admin'] },
  restructure_org_positions: { kind: 'roles', roles: ['admin'] },
  sample_cleanup_health: { kind: 'roles', roles: ['admin'] },
  seed_bpwi_iloilo_org_chart: { kind: 'roles', roles: ['admin'] },
  seed_nwrb_sources_from_locations: { kind: 'roles', roles: ['admin', 'manager'] },
  send_accomplishment_nudge: { kind: 'roles', roles: ['admin', 'manager', 'scheduler'], note: 'or any user with can_approve' },
  setup_health: { kind: 'roles', roles: ['admin'], note: 'the service role is also allowed' },
  submit_change_request: { kind: 'roles', roles: ['admin'] },
  swap_gensets: { kind: 'roles', roles: ['admin', 'scheduler'] },
  transfer_genset: { kind: 'roles', roles: ['admin', 'scheduler'] },
  update_org_chart_meta: { kind: 'roles', roles: ['admin', 'manager'] },
};

export async function runDefinerAuthorizationAudit(ctx: SqlIntegrationContext) {
  const { db } = ctx;
  const callable = await db.query<{ name: string; src: string }>(
    `select p.proname::text as name, p.prosrc as src
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef and p.prorettype <> 'trigger'::regtype
        and has_function_privilege('authenticated', p.oid, 'execute')
      order by p.proname`,
  );

  const names = callable.rows.map((r) => r.name);
  assert.deepEqual(
    names.filter((n) => !(n in ACCESS)),
    [],
    'a new SECURITY DEFINER function can be called by signed-in users: add it to ACCESS (helper, self or the exact roles) in 12-definer-authorization-audit.ts after reviewing its role check',
  );
  assert.deepEqual(
    Object.keys(ACCESS).filter((n) => !names.includes(n)),
    [],
    'ACCESS lists a function that no longer exists or is no longer callable by signed-in users; remove it',
  );

  for (const fn of callable.rows) {
    const access = ACCESS[fn.name];
    if (access.kind === 'helper') {
      assert.equal(writesData(fn.src), false, `${fn.name} is declared a read-only helper but writes data`);
    } else if (access.kind === 'self') {
      assert.ok(usesCallerIdentity(fn.src), `${fn.name} is declared self-service but never uses auth.uid()`);
    } else {
      assert.deepEqual(
        rolesChecked(fn.src),
        [...access.roles].sort(),
        `${fn.name} authorizes a different set of roles than declared. If the change is intended, update ACCESS; if not, a role was added by mistake (it skips row-level security)`,
      );
    }
  }
}
