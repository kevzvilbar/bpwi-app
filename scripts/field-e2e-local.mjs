// Runs only against a new disposable Supabase CLI stack. Never load the developer's .env.
import { AUTHENTICATED_WORKFLOWS } from '../lib/e2e-report.ts';
import { manilaToday } from '../lib/date.ts';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workdir = mkdtempSync(join(tmpdir(), 'bpwi-field-'));
const project = join(workdir, 'supabase');
mkdirSync(project);
cpSync('supabase/migrations', join(project, 'migrations'), { recursive: true });
writeFileSync(join(project, 'config.toml'), `project_id = "bpwi-field-${randomUUID()}"
[api]
port = 57321
[db]
port = 57322
shadow_port = 57320
major_version = 17
[db.seed]
enabled = false
[studio]
enabled = false
[local_smtp]
enabled = false
[analytics]
enabled = false
[edge_runtime]
enabled = false
`);

function cli(...args) {
  // On Windows the CLI may be installed as an npm .cmd shim. All arguments are constants.
  return execFileSync('supabase', args, {
    cwd: workdir, shell: process.platform === 'win32', encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

try {
  cli('start', '-x', 'studio,postgres-meta,mailpit,imgproxy,edge-runtime,logflare,vector,supavisor');
  await testField(JSON.parse(cli('status', '-o', 'json')));
} finally {
  cli('stop', '--no-backup');
  rmSync(workdir, { recursive: true });
}

async function testField(stack) {
  if (stack.API_URL !== 'http://127.0.0.1:57321' || !stack.SECRET_KEY || !stack.PUBLISHABLE_KEY) {
    throw new Error('Expected a disposable local Supabase stack on port 57321.');
  }
  const db = createClient(stack.API_URL, stack.SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  async function checked(operation) {
    const { data, error } = await operation;
    if (error) throw new Error(error.message);
    return data;
  }

  const orgs = await checked(db.from('organizations').select('id').limit(1));
  if (orgs.length) throw new Error('The field test requires an empty local project.');
  const organization_id = await checked(db.rpc('bootstrap_initial_org_admin', { p_org_name: 'BPWI E2E' }));
  const env = {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: stack.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.PUBLISHABLE_KEY,
    NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP: 'true',
    SUPABASE_SECRET_KEY: stack.SECRET_KEY,
    CRON_SECRET: randomUUID(),
    E2E_STAGING_PROJECT_REF: '127.0.0.1',
    E2E_ALLOW_MUTATIONS: 'true',
    PLAYWRIGHT_JSON_OUTPUT_NAME: 'playwright-report/field-results.json',
  };
  const operator = await checked(db.from('operators').insert({
    organization_id, full_name: 'Field Tester',
  }).select('id').single());
  const users = {};
  for (const role of ['admin', 'operator', 'manager']) {
    const email = role + '@bpwi.example';
    const password = randomUUID() + '!aA7';
    const { user } = await checked(db.auth.admin.createUser({ email, password, email_confirm: true }));
    users[role] = user.id;
    await checked(db.from('user_profiles').update({
      role, is_active: true, full_name: 'Field ' + role, operator_id: role === 'operator' ? operator.id : null,
    }).eq('id', user.id).select('id').single());
    env['E2E_' + role.toUpperCase() + '_EMAIL'] = email;
    env['E2E_' + role.toUpperCase() + '_PASSWORD'] = password;
  }
  await checked(db.from('pm_locations').insert([
    { organization_id, name: 'BAR Well 1', site_type: 'well', area_code: 'BAR' },
    { organization_id, name: 'LEG Tank 1', site_type: 'tank', area_code: 'LEG' },
    { organization_id, name: 'Pavia Plant', site_type: 'plant', area_code: 'PLANT' },
  ]));
  await checked(db.from('pm_activity_types').insert([
    { organization_id, code: 'PUMP', label: 'Pump House Monitoring', short_label: 'Pump' },
    { organization_id, code: 'TANK', label: 'Tank Cleaning', short_label: 'Tank' },
    { organization_id, code: 'PULL', label: 'Well Pull Out', short_label: 'Pull' },
  ]));

  // The manager can propose but has no direct edit grant. Start with an assigned first cell.
  await checked(db.from('operators').update({ department_head_id: users.manager }).eq('id', operator.id));
  const shifts = await checked(db.from('shift_types').insert([
    { organization_id, code: 'AM', start_time: '06:00', end_time: '14:00', duration_hours: 8 },
    { organization_id, code: 'PM', start_time: '14:00', end_time: '22:00', duration_hours: 8 },
  ]).select('id,code'));
  const area = await checked(db.from('area_codes').insert({ organization_id, code: 'BAR', name: 'BAR' }).select('id').single());
  await checked(db.from('schedule_assignments').insert({
    organization_id, operator_id: operator.id, schedule_date: manilaToday().slice(0, 7) + '-01',
    shift_type_id: shifts.find(shift => shift.code === 'AM').id, area_code_id: area.id, created_by: users.admin,
  }));

  // Keep this dated source independent of the live roster and leave the report unsaved.
  const pavia = await checked(db.from('operators').insert({
    organization_id, full_name: 'E2E Pavia Operator', sort_order: 10,
  }).select('id').single());
  await checked(db.from('pavia_plant_daily_readings').insert({
    organization_id, logged_by_operator_id: pavia.id, reading_date: '2025-01-15', reading_time: '10:00',
    power_meter_kwh: 12345, intake_raw_m3: 1200, pre_mmf_m3: 1100, post_bf_product_m3: 1000,
    distribution_m3: 900, free_water_m3: 100, notes: 'E2E-PAVIA-20250115',
  }));

  function run(...args) {
    execFileSync(process.execPath, args, { env, stdio: 'inherit' });
  }
  run('node_modules/next/dist/bin/next', 'build');
  run('node_modules/@playwright/test/cli.js', 'test', '--grep', AUTHENTICATED_WORKFLOWS.join('|'), '--workers=1', '--reporter=list,json');
  run('scripts/assert-e2e-workflows-ran.mjs', env.PLAYWRIGHT_JSON_OUTPUT_NAME, String(AUTHENTICATED_WORKFLOWS.length));
}
