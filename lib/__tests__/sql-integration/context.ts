import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

export const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase', 'migrations');

export const VALID_PNG_SIG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
export const VALID_WEBP_SIG =
  'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';

export const DENIED_ERR =
  /row-level security|not allowed|Department heads|Schedulers|Only admins|Operators/i;

export const SERVICE_ROLE_ONLY_TABLES = new Set([
  'route_compute_cache',
  'route_compute_rate_hits',
  'sample_photo_cleanup',
  'setup_health_probes',
]);

export type RunAsFn = <T>(
  uid: string | null,
  fn: () => Promise<T>,
  commit?: boolean,
) => Promise<T>;

export type AssertBlockedSqlFn = (
  uid: string,
  sql: string,
  params: unknown[],
  label: string,
) => Promise<void>;

export interface SqlIntegrationContext {
  db: PGlite;
  runAs: RunAsFn;
  assertBlockedSql: AssertBlockedSqlFn;
  adminId: string;
  mgr1Id: string;
  mgrApproverId: string;
  orgId: string;
  org2Id: string;
  opId: string;
  foreignOpId: string;
  subUserId: string;
  assignedUserId: string;
  subOpId: string;
  unlinkedOpUserId: string;
  schedUserId: string;
  viewerUserId: string;
  manilaTodaySql: string;
}

export async function initSupabaseShim(db: PGlite) {
  await db.exec(`
    create schema if not exists auth;
    create schema if not exists storage;

    do $$ begin
      create role authenticated;
    exception when duplicate_object then null;
    end $$;

    do $$ begin
      create role anon;
    exception when duplicate_object then null;
    end $$;

    do $$ begin
      create role service_role;
    exception when duplicate_object then null;
    end $$;

    create table if not exists auth.users (
      id uuid primary key default gen_random_uuid(),
      email text,
      raw_user_meta_data jsonb default '{}'::jsonb,
      raw_app_meta_data jsonb default '{}'::jsonb,
      created_at timestamptz not null default now()
    );

    create or replace function auth.uid() returns uuid
    language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;

    create or replace function auth.role() returns text
    language sql stable as $$
      select nullif(current_setting('request.jwt.claim.role', true), '')
    $$;

    create table if not exists storage.buckets (
      id text primary key,
      name text not null,
      public boolean default false,
      file_size_limit bigint,
      allowed_mime_types text[]
    );

    create table if not exists storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text,
      name text,
      owner uuid default auth.uid()
    );
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;
    grant select, insert, update, delete on storage.objects to authenticated;

    do $$ begin
      create publication supabase_realtime;
    exception when duplicate_object then null;
    end $$;
  `);
}

export async function setAuthUid(db: PGlite, uid: string | null) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
}

export function createRunAs(db: PGlite): RunAsFn {
  return async <T,>(uid: string | null, fn: () => Promise<T>, commit = false): Promise<T> => {
    await setAuthUid(db, uid);
    await db.exec('begin; set local role authenticated;');
    try {
      const out = await fn();
      await db.exec(commit ? 'commit;' : 'rollback;');
      return out;
    } catch (err) {
      await db.exec('rollback;');
      throw err;
    }
  };
}

export function createAssertBlockedSql(db: PGlite, runAs: RunAsFn): AssertBlockedSqlFn {
  return async (uid: string, sql: string, params: unknown[], label: string) => {
    let affected = 0;
    try {
      affected = await runAs(uid, async () => (await db.query(sql, params)).affectedRows ?? 0);
    } catch (err) {
      assert.match(
        String(err instanceof Error ? err.message : err),
        DENIED_ERR,
        `${label} rejected with unexpected error`,
      );
      return;
    }
    assert.equal(affected, 0, `${label} should affect 0 rows when not throwing`);
  };
}

export async function createMigratedTestContext(): Promise<SqlIntegrationContext> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await initSupabaseShim(db);

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  assert.ok(files.length >= 30, `Expected >= 30 migrations, found ${files.length}`);

  for (const f of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    try {
      await db.exec(sql);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.fail(`Migration ${f} failed in PGlite: ${msg}`);
    }
  }

  const runAs = createRunAs(db);
  const assertBlockedSql = createAssertBlockedSql(db, runAs);
  const manilaTodaySql = (
    await db.query<{ d: string }>(`select to_char((now() at time zone 'Asia/Manila')::date, 'YYYY-MM-DD') as d`)
  ).rows[0].d;

  return {
    db,
    runAs,
    assertBlockedSql,
    adminId: '',
    mgr1Id: '',
    mgrApproverId: '',
    orgId: '',
    org2Id: '',
    opId: '',
    foreignOpId: '',
    subUserId: '',
    assignedUserId: '',
    subOpId: '',
    unlinkedOpUserId: '',
    schedUserId: '',
    viewerUserId: '',
    manilaTodaySql,
  };
}

/**
 * Reviewer-edit guards on a submitted incident report (076 content freeze, 077 routing freeze).
 */
export async function assertReviewerEditsRejected(
  db: PGlite,
  _runAs: RunAsFn,
  reviewerId: string,
  reportId: string,
  otherUserId: string,
) {
  const cases: Array<[string, unknown[], RegExp]> = [
    [
      `update incident_reports set status = 'noted', incident_details = 'Altered by reviewer' where id = $1`,
      [reportId],
      /cannot be altered during review/i,
    ],
    [
      `update incident_reports set status = 'noted', involved_operator_ids = array[$2::uuid] where id = $1`,
      [reportId, otherUserId],
      /Routing of a submitted incident report/i,
    ],
    [
      `update incident_reports set status = 'noted', assigned_superior_id = $2 where id = $1`,
      [reportId, otherUserId],
      /Routing of a submitted incident report/i,
    ],
  ];
  for (const [sql, params, expected] of cases) {
    await setAuthUid(db, reviewerId);
    await db.exec('begin; set local role authenticated;');
    try {
      await assert.rejects(db.query(sql, params), expected);
    } finally {
      await db.exec('rollback;');
    }
  }
}

/**
 * Executes one or more historical migration files inside a rolled-back transaction so
 * legacy backfill or upgrade-path tests never revert the live schema for subsequent tests.
 */
export async function runInRollbackWithMigrations<T>(
  db: PGlite,
  fn: (applyMigration: (filename: string) => Promise<void>) => Promise<T>,
): Promise<T> {
  await setAuthUid(db, null);
  await db.exec('begin;');
  try {
    const applyMigration = async (filename: string) => {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8');
      await db.exec(sql);
    };
    return await fn(applyMigration);
  } finally {
    await db.exec('rollback;');
  }
}

/**
 * Re-executes modern SQL migrations (`fromMigration`..latest, defaulting to `082`) in strict
 * ascending order so idempotency is verified without ever reverting functions, triggers, or policies.
 */
export async function replayAllMigrationsInOrder(db: PGlite, fromMigration = 82): Promise<number> {
  await setAuthUid(db, null);
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql') && Number(f.slice(0, 3)) >= fromMigration)
    .sort();
  for (const f of files) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
    try {
      await db.exec(sql);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      assert.fail(`Idempotent re-run of migration ${f} failed in PGlite: ${msg}`);
    }
  }
  return files.length;
}

/**
 * Dates for scenarios that insert activities. The database only accepts an activity date within the last 14 days, so a
 * hard-coded date turns a passing test red once it ages out. Use these instead of a literal 20YY-MM-DD there.
 */
export function manilaToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now);
}

export function shiftDate(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * `recentDate(n)` is n days after the latest Thursday that is no later than yesterday (Manila), so a scenario written
 * as "Thu, with Tue = -2 and Wed = -1" keeps its weekdays and always lands 1-8 days back.
 */
export function recentDate(offsetFromThursday = 0, now: Date = new Date()): string {
  const yesterday = shiftDate(manilaToday(now), -1);
  const weekday = new Date(`${yesterday}T00:00:00Z`).getUTCDay(); // 4 = Thursday
  return shiftDate(yesterday, -((weekday - 4 + 7) % 7) + offsetFromThursday);
}

/**
 * Some scenarios date logs on a fixed weekday up to 12 days back to test reminders and repair links. They are not
 * about the 3-day late-entry limit (104, covered in late-entry.ts), so the window is widened while they run.
 */
export async function withWideEntryWindow(db: PGlite, run: () => Promise<void>): Promise<void> {
  const def = (await db.query<{ def: string }>(
    "select pg_get_functiondef('public.touch_daily_activities_updated_at'::regproc) as def")).rows[0].def;
  assert.ok(def.includes('v_manila_today - 3'), 'late-entry window not found in the trigger');
  await db.exec(def.replace('v_manila_today - 3', 'v_manila_today - 14'));
  try {
    await run();
  } finally {
    await db.exec('reset role;');
    await db.exec(def);
  }
}
