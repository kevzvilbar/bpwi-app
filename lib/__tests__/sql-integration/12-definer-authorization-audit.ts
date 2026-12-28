import assert from 'node:assert/strict';
import { computePermissions } from '../../permissions.ts';
import type { SqlIntegrationContext } from './context.ts';
import { resolveHelperRoles, rolesChecked, usesCallerIdentity, writesData } from './definer-roles.ts';

/**
 * How each SECURITY DEFINER function that `authenticated` can call decides who may use it. A definer function skips
 * row-level security, so its own role check (direct or via a `public.can_*()` capability helper) is the only
 * protection: this registry is the review gate.
 *
 *   helper : read-only context lookup (no writes).
 *   self   : acts only on the caller's own data via auth.uid().
 *   roles  : the app roles named in its role checks (including called capability helpers), exactly. Adding or
 *            removing a role changes this list, so the change has to be made (and reviewed) here too.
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
  facility_status_at: { kind: 'roles', roles: ['admin', 'manager', 'operator', 'scheduler'] },
  correct_activity_time: { kind: 'roles', roles: ['admin'] },
  decide_late_log: { kind: 'roles', roles: ['admin'] },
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
  pavia_shift_history: { kind: 'roles', roles: ['admin', 'manager', 'operator', 'scheduler'] },
  setup_health: { kind: 'roles', roles: ['admin'], note: 'the service role is also allowed' },
  submit_change_request: { kind: 'roles', roles: ['admin'] },
  swap_gensets: { kind: 'roles', roles: ['admin', 'scheduler'] },
  transfer_genset: { kind: 'roles', roles: ['admin', 'scheduler'] },
  update_org_chart_meta: { kind: 'roles', roles: ['admin', 'manager'] },
};

const EXPECTED_CAPABILITY_HELPERS = [
  'can_access_setup',
  'can_approve_requests',
  'can_close_pm',
  'can_dispatch_job_orders',
  'can_edit_org_chart',
  'can_edit_schedule',
  'can_generate_schedule',
  'can_log_activity',
  'can_log_sample_activity',
  'can_manage_gensets',
  'can_manage_nwrb_sources',
  'can_propose_requests',
  'can_restructure_org_chart',
  'can_send_accomplishment_nudge',
  'can_verify_activity',
  'can_view_org_chart',
] as const;

type SqlCapabilityRow = {
  can_edit_schedule: boolean;
  can_generate_schedule: boolean;
  can_approve_requests: boolean;
  can_propose_requests: boolean;
  can_close_pm: boolean;
  can_log_activity: boolean;
  can_log_sample_activity: boolean;
  can_verify_activity: boolean;
  can_view_org_chart: boolean;
  can_edit_org_chart: boolean;
  can_restructure_org_chart: boolean;
  can_access_setup: boolean;
  can_dispatch_job_orders: boolean;
  can_manage_gensets: boolean;
  can_manage_nwrb_sources: boolean;
  can_send_accomplishment_nudge: boolean;
};

async function queryCapabilitiesAs(
  ctx: SqlIntegrationContext,
  uid: string,
): Promise<SqlCapabilityRow> {
  const { db } = ctx;
  await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
  await db.exec('set local role authenticated;');
  try {
    const res = await db.query<SqlCapabilityRow>(
      `select
         can_edit_schedule() as can_edit_schedule,
         can_generate_schedule() as can_generate_schedule,
         can_approve_requests() as can_approve_requests,
         can_propose_requests() as can_propose_requests,
         can_close_pm() as can_close_pm,
         can_log_activity() as can_log_activity,
         can_log_sample_activity() as can_log_sample_activity,
         can_verify_activity() as can_verify_activity,
         can_view_org_chart() as can_view_org_chart,
         can_edit_org_chart() as can_edit_org_chart,
         can_restructure_org_chart() as can_restructure_org_chart,
         can_access_setup() as can_access_setup,
         can_dispatch_job_orders() as can_dispatch_job_orders,
         can_manage_gensets() as can_manage_gensets,
         can_manage_nwrb_sources() as can_manage_nwrb_sources,
         can_send_accomplishment_nudge() as can_send_accomplishment_nudge`,
    );
    // Both organizations have a matching fixture. RLS must only allow the caller's own row.
    const gensets = await db.query<{ organization_id: string }>(
      "update gensets set notes = 'checked' where control_no = 'GS-PERM-094' returning organization_id",
    );
    const sources = await db.query<{ organization_id: string }>(
      "update nwrb_sources set meter_brand = 'checked' where source_name = 'Permission well 094' returning organization_id",
    );
    const ownRow = [{ organization_id: ctx.orgId }];
    assert.deepEqual(gensets.rows, res.rows[0].can_manage_gensets ? ownRow : [], 'genset RLS for ' + uid);
    assert.deepEqual(sources.rows, res.rows[0].can_manage_nwrb_sources ? ownRow : [], 'source RLS for ' + uid);
    return res.rows[0];
  } finally {
    await db.exec('reset role;');
  }
}

export async function runDefinerAuthorizationAudit(ctx: SqlIntegrationContext) {
  const { db, orgId, adminId, schedUserId, mgr1Id, assignedUserId, viewerUserId } = ctx;

  // 1. Audit centralized `public.can_%` SQL capability helpers from live `pg_proc`
  const helpers = await db.query<{
    name: string;
    src: string;
    volatile: string;
    secdef: boolean;
    config: string[] | null;
    anon_exec: boolean;
    pub_exec: boolean;
    auth_exec: boolean;
  }>(
    `select
       p.proname::text as name,
       p.prosrc as src,
       p.provolatile::text as volatile,
       p.prosecdef as secdef,
       p.proconfig as config,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('public', p.oid, 'execute') as pub_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname like 'can_%'
       and p.prorettype = 'boolean'::regtype
     order by p.proname`,
  );

  assert.deepEqual(
    helpers.rows.map((h) => h.name),
    [...EXPECTED_CAPABILITY_HELPERS],
    'public.can_* capability helper inventory must match EXPECTED_CAPABILITY_HELPERS',
  );

  const helperSources: Record<string, string> = {};
  for (const h of helpers.rows) {
    assert.equal(h.volatile, 's', `${h.name} must be STABLE`);
    assert.equal(h.secdef, false, `${h.name} should be SECURITY INVOKER (delegating to hardened context helpers)`);
    assert.ok(
      (h.config ?? []).some((c) => /^search_path\s*=\s*public$/i.test(c)),
      `${h.name} must pin search_path = public`,
    );
    assert.equal(h.anon_exec, false, `${h.name} must revoke EXECUTE from anon`);
    assert.equal(h.pub_exec, false, `${h.name} must revoke EXECUTE from PUBLIC`);
    assert.equal(h.auth_exec, true, `${h.name} must grant EXECUTE to authenticated`);
    helperSources[h.name] = h.src;
  }
  const helperRoles = resolveHelperRoles(helperSources);

  // 2. Audit every callable SECURITY DEFINER function (resolving capability helpers dynamically)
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
        rolesChecked(fn.src, helperRoles),
        [...access.roles].sort(),
        `${fn.name} authorizes a different set of roles than declared. If the change is intended, update ACCESS; if not, a role was added by mistake (it skips row-level security)`,
      );
    }
  }

  // 3. Enforce 1:1 parity between client `computePermissions()` (lib/permissions.ts) and live SQL capability helpers
  await db.exec('begin;');
  try {
    // Ensure baseline flags are deterministic inside this rolled-back transaction
    await db.query(`update user_profiles set can_approve = false, is_active = true where id = $1`, [schedUserId]);
    await db.query(`update user_profiles set can_approve = false, is_active = true where id = $1`, [mgr1Id]);
    await db.query(`delete from edit_grants where user_id = $1`, [mgr1Id]);

    const foreign = await db.query<{ id: string }>(
      "insert into organizations (name) values ('Asset policy test org') returning id",
    );
    for (const organization of [orgId, foreign.rows[0].id]) {
      await db.query(
        "insert into gensets (organization_id, control_no, status) values ($1, 'GS-PERM-094', 'standby_yard')",
        [organization],
      );
      await db.query(
        "insert into nwrb_sources (organization_id, source_name) values ($1, 'Permission well 094')",
        [organization],
      );
    }

    const scenarios: {
      label: string;
      uid: string;
      setup?: () => Promise<void>;
      cleanup?: () => Promise<void>;
      permCtx: Parameters<typeof computePermissions>[0];
      expectedOperational: {
        can_dispatch_job_orders: boolean;
        can_manage_gensets: boolean;
        can_manage_nwrb_sources: boolean;
        can_send_accomplishment_nudge: boolean;
      };
    }[] = [
      {
        label: 'active admin',
        uid: adminId,
        permCtx: { role: 'admin', isActive: true, canApproveFlag: false, hasLiveEditGrant: false },
        expectedOperational: {
          can_dispatch_job_orders: true,
          can_manage_gensets: true,
          can_manage_nwrb_sources: true,
          can_send_accomplishment_nudge: true,
        },
      },
      {
        label: 'active scheduler (no delegated approval)',
        uid: schedUserId,
        permCtx: { role: 'scheduler', isActive: true, canApproveFlag: false, hasLiveEditGrant: false },
        expectedOperational: {
          can_dispatch_job_orders: false,
          can_manage_gensets: true,
          can_manage_nwrb_sources: false,
          can_send_accomplishment_nudge: true,
        },
      },
      {
        label: 'active scheduler (with can_approve = true)',
        uid: schedUserId,
        setup: async () => {
          await db.query(`update user_profiles set can_approve = true where id = $1`, [schedUserId]);
        },
        cleanup: async () => {
          await db.query(`update user_profiles set can_approve = false where id = $1`, [schedUserId]);
        },
        permCtx: { role: 'scheduler', isActive: true, canApproveFlag: true, hasLiveEditGrant: false },
        expectedOperational: {
          can_dispatch_job_orders: false,
          can_manage_gensets: true,
          can_manage_nwrb_sources: false,
          can_send_accomplishment_nudge: true,
        },
      },
      {
        label: 'active manager (no edit grant)',
        uid: mgr1Id,
        permCtx: { role: 'manager', isActive: true, canApproveFlag: false, hasLiveEditGrant: false },
        expectedOperational: {
          can_dispatch_job_orders: true,
          can_manage_gensets: false,
          can_manage_nwrb_sources: true,
          can_send_accomplishment_nudge: true,
        },
      },
      {
        label: 'active manager (with live edit grant)',
        uid: mgr1Id,
        setup: async () => {
          await db.query(
            `insert into edit_grants (organization_id, user_id, starts_at, ends_at, granted_by)
             values ($1, $2, now() - interval '5 minutes', now() + interval '1 hour', $3)`,
            [orgId, mgr1Id, adminId],
          );
        },
        cleanup: async () => {
          await db.query(`delete from edit_grants where user_id = $1`, [mgr1Id]);
        },
        permCtx: { role: 'manager', isActive: true, canApproveFlag: false, hasLiveEditGrant: true },
        expectedOperational: {
          can_dispatch_job_orders: true,
          can_manage_gensets: true,
          can_manage_nwrb_sources: true,
          can_send_accomplishment_nudge: true,
        },
      },
      {
        label: 'active operator',
        uid: assignedUserId,
        permCtx: { role: 'operator', isActive: true, canApproveFlag: false, hasLiveEditGrant: false },
        expectedOperational: {
          can_dispatch_job_orders: false,
          can_manage_gensets: false,
          can_manage_nwrb_sources: false,
          can_send_accomplishment_nudge: false,
        },
      },
      {
        label: 'operator with delegated approval',
        uid: assignedUserId,
        setup: async () => {
          await db.query('update user_profiles set can_approve = true where id = $1', [assignedUserId]);
        },
        cleanup: async () => {
          await db.query('update user_profiles set can_approve = false where id = $1', [assignedUserId]);
        },
        permCtx: { role: 'operator', isActive: true, canApproveFlag: true },
        expectedOperational: {
          can_dispatch_job_orders: false,
          can_manage_gensets: false,
          can_manage_nwrb_sources: false,
          can_send_accomplishment_nudge: true,
        },
      },
      {
        label: 'active viewer',
        uid: viewerUserId,
        permCtx: { role: 'viewer', isActive: true, canApproveFlag: false, hasLiveEditGrant: false },
        expectedOperational: {
          can_dispatch_job_orders: false,
          can_manage_gensets: false,
          can_manage_nwrb_sources: false,
          can_send_accomplishment_nudge: false,
        },
      },
      {
        label: 'inactive admin (is_active = false)',
        uid: 'eeeeeeee-9292-4929-8929-eeeeeeeeeeee',
        setup: async () => {
          const inactiveAdminId = 'eeeeeeee-9292-4929-8929-eeeeeeeeeeee';
          await db.query(
            `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data)
             values ($1, 'inactive-admin-092@bpwi.test', '{"full_name":"Inactive Admin"}'::jsonb, jsonb_build_object('organization_id', $2::text))`,
            [inactiveAdminId, orgId],
          );
          await db.query(
            `update user_profiles set role = 'admin', is_active = false, can_approve = true where id = $1`,
            [inactiveAdminId],
          );
        },
        permCtx: { role: 'admin', isActive: false, canApproveFlag: true, hasLiveEditGrant: false },
        expectedOperational: {
          can_dispatch_job_orders: false,
          can_manage_gensets: false,
          can_manage_nwrb_sources: false,
          can_send_accomplishment_nudge: false,
        },
      },
      {
        label: 'inactive manager (with can_approve = true and live edit grant)',
        uid: mgr1Id,
        setup: async () => {
          await db.query(
            `update user_profiles set is_active = false, can_approve = true where id = $1`,
            [mgr1Id],
          );
          await db.query(
            `insert into edit_grants (organization_id, user_id, starts_at, ends_at, granted_by)
             values ($1, $2, now() - interval '5 minutes', now() + interval '1 hour', $3)`,
            [orgId, mgr1Id, adminId],
          );
        },
        cleanup: async () => {
          await db.query(`delete from edit_grants where user_id = $1`, [mgr1Id]);
          await db.query(
            `update user_profiles set is_active = true, can_approve = false where id = $1`,
            [mgr1Id],
          );
        },
        permCtx: { role: 'manager', isActive: false, canApproveFlag: true, hasLiveEditGrant: true },
        expectedOperational: {
          can_dispatch_job_orders: false,
          can_manage_gensets: false,
          can_manage_nwrb_sources: false,
          can_send_accomplishment_nudge: false,
        },
      },
    ];

    for (const sc of scenarios) {
      if (sc.setup) await sc.setup();
      try {
        const sql = await queryCapabilitiesAs(ctx, sc.uid);
        const client = computePermissions(sc.permCtx);
        assert.deepEqual(
          {
            canEditSchedule: sql.can_edit_schedule,
            canGenerateSchedule: sql.can_generate_schedule,
            canApproveRequests: sql.can_approve_requests,
            canProposeRequests: sql.can_propose_requests,
            canClosePm: sql.can_close_pm,
            canLogActivity: sql.can_log_activity,
            canLogSampleActivity: sql.can_log_sample_activity,
            canDispatchJobOrders: sql.can_dispatch_job_orders,
            canSendAccomplishmentNudge: sql.can_send_accomplishment_nudge,
            canManageNwrbSources: sql.can_manage_nwrb_sources,
            canManageGensets: sql.can_manage_gensets,
            canVerifyActivity: sql.can_verify_activity,
            canViewOrgChart: sql.can_view_org_chart,
            canEditOrgChart: sql.can_edit_org_chart,
            canRestructureOrgChart: sql.can_restructure_org_chart,
            canAccessSetup: sql.can_access_setup,
          },
          {
            canEditSchedule: client.canEditSchedule,
            canGenerateSchedule: client.canGenerateSchedule,
            canApproveRequests: client.canApproveRequests,
            canProposeRequests: client.canProposeRequests,
            canClosePm: client.canClosePm,
            canLogActivity: client.canLogActivity,
            canLogSampleActivity: client.canLogSampleActivity,
            canDispatchJobOrders: client.canDispatchJobOrders,
            canSendAccomplishmentNudge: client.canSendAccomplishmentNudge,
            canManageNwrbSources: client.canManageNwrbSources,
            canManageGensets: client.canManageGensets,
            canVerifyActivity: client.canVerifyActivity,
            canViewOrgChart: client.canViewOrgChart,
            canEditOrgChart: client.canEditOrgChart,
            canRestructureOrgChart: client.canRestructureOrgChart,
            canAccessSetup: client.canAccessSetup,
          },
          `Client computePermissions() drifted from SQL capability helpers for ${sc.label}`,
        );
        assert.deepEqual(
          {
            can_dispatch_job_orders: sql.can_dispatch_job_orders,
            can_manage_gensets: sql.can_manage_gensets,
            can_manage_nwrb_sources: sql.can_manage_nwrb_sources,
            can_send_accomplishment_nudge: sql.can_send_accomplishment_nudge,
          },
          sc.expectedOperational,
          `Operational SQL capability helpers drifted for ${sc.label}`,
        );
      } finally {
        if (sc.cleanup) await sc.cleanup();
      }
    }
  } finally {
    await db.exec('rollback;');
  }
}
