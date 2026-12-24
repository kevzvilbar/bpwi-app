// Fails a Vercel production build when the database is behind the migrations in this repo.
// Runs from `prebuild`. Skips previews, CI and local builds. SKIP_DB_CHECK=true is the emergency override.
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';

/** Highest migration number that registers a setup_health probe, i.e. the one the database must report. */
export function latestProbedMigration(dir = 'supabase/migrations') {
  const numbers = readdirSync(dir)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f) && readFileSync(`${dir}/${f}`, 'utf8').includes('setup_health_probes'))
    .map((f) => Number(f.slice(0, 3)));
  return Math.max(...numbers);
}

/** Returns the reason to block the deploy, or '' when the database is up to date. */
export function describeDbProblem(data, expected) {
  const checks = Array.isArray(data?.checks) ? data.checks : [];
  if (checks.length === 0) return 'setup_health() returned no checks.';
  const applied = Math.max(...checks.map((c) => Number(c.migration)));
  if (applied < expected) return `Database is at migration ${applied}, this release needs ${expected}.`;
  const failed = checks.filter((c) => c.ok !== true).map((c) => `${c.migration}:${c.object}`);
  return failed.length > 0 ? `Failed schema checks: ${failed.join(', ')}` : '';
}

async function main() {
  const env = process.env;
  if (env.VERCEL_ENV !== 'production') return;
  if (env.SKIP_DB_CHECK === 'true') {
    console.warn('[db-check] SKIPPED because SKIP_DB_CHECK=true.');
    return;
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = (env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY is missing.');

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc('setup_health');
  if (error) throw new Error(`setup_health() failed: ${error.message}`);
  const expected = latestProbedMigration();
  const problem = describeDbProblem(data, expected);
  if (problem) throw new Error(`${problem} Apply migrations (supabase db push), then redeploy.`);
  console.log(`[db-check] Database is up to date (migration ${expected}).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`[db-check] ${err.message}`);
    process.exit(1);
  });
}
