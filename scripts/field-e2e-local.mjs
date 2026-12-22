// Runs only against a new disposable Supabase CLI stack. Never load the developer's .env.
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
[inbucket]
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
  for (const role of ['admin', 'operator']) {
    const email = role + '@bpwi.example';
    const password = randomUUID() + '!aA7';
    const { user } = await checked(db.auth.admin.createUser({ email, password, email_confirm: true }));
    await checked(db.from('user_profiles').update({
      role, is_active: true, full_name: 'Field ' + role, operator_id: role === 'operator' ? operator.id : null,
    }).eq('id', user.id).select('id').single());
    env['E2E_' + role.toUpperCase() + '_EMAIL'] = email;
    env['E2E_' + role.toUpperCase() + '_PASSWORD'] = password;
  }
  await checked(db.from('pm_locations').insert({ organization_id, name: 'BAR Well 1', site_type: 'well', area_code: 'BAR' }));
  await checked(db.from('pm_activity_types').insert({ organization_id, code: 'PUMP', label: 'Pump House Monitoring', short_label: 'Pump' }));

  function run(...args) {
    execFileSync(process.execPath, args, { env, stdio: 'inherit' });
  }
  run('node_modules/next/dist/bin/next', 'build');
  run('node_modules/@playwright/test/cli.js', 'test', '--grep', '@field', '--workers=1', '--reporter=list,json');
  run('scripts/assert-e2e-workflows-ran.mjs', env.PLAYWRIGHT_JSON_OUTPUT_NAME, '2');
}
