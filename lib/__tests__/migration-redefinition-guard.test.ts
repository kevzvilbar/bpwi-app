/**
 * Migration function-redefinition diff guard.
 *
 * Several PostgreSQL trigger and RPC functions (such as `setup_health()`,
 * `validate_daily_activity_site()`, `touch_daily_activities_updated_at()`,
 * `sync_consumable_inventory_from_activity()`, and `activity_media_is_referenced()`)
 * are redefined wholesale via `CREATE OR REPLACE FUNCTION` across migrations.
 *
 * This test parses every function definition across `supabase/migrations/*.sql`
 * in chronological order and verifies that later redefinitions never silently
 * drop security qualifiers, health probes, validation rules, delegated handlers,
 * or table references introduced by earlier versions.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase', 'migrations');

interface FunctionVersion {
  file: string;
  migrationNum: number;
  name: string;
  isDefiner: boolean;
  hasSearchPath: boolean;
  body: string;
  full: string;
}

function extractFunctionVersions(): Map<string, FunctionVersion[]> {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const byFn = new Map<string, FunctionVersion[]>();
  const headerRe =
    /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\([^)]*\)\s*returns\s+[^\n]+/gi;

  for (const file of files) {
    const migrationNum = Number(file.slice(0, 3));
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    let m: RegExpExecArray | null;
    while ((m = headerRe.exec(sql)) !== null) {
      const start = m.index;
      const after = sql.slice(start);
      const dollarMatch = after.match(/\$[a-zA-Z0-9_]*\$/);
      if (!dollarMatch) continue;
      const tag = dollarMatch[0];
      const p1 = after.indexOf(tag);
      const p2 = after.indexOf(tag, p1 + tag.length);
      if (p2 < 0) continue;
      const body = after.slice(p1 + tag.length, p2);
      const semi = after.indexOf(';', p2 + tag.length);
      const full = after.slice(0, semi > 0 ? semi + 1 : p2 + tag.length + 200);
      const name = m[1].toLowerCase();
      const entry: FunctionVersion = {
        file,
        migrationNum,
        name,
        isDefiner: /security\s+definer/i.test(full),
        hasSearchPath: /set\s+search_path\s*=/i.test(full),
        body,
        full,
      };
      const list = byFn.get(name) ?? [];
      list.push(entry);
      byFn.set(name, list);
    }
  }
  return byFn;
}

function extractRaiseMessages(body: string): string[] {
  return [...body.matchAll(/raise\s+exception\s+'([^']+)'/gi)].map((m) =>
    m[1].replace(/\s+/g, ' ').trim(),
  );
}

function extractSetupHealthProbes(body: string): string[] {
  return [...body.matchAll(/\(\s*(\d+)\s*,\s*'([^']+)'\s*,/g)].map((m) => `${m[1]}:${m[2]}`);
}

function extractDelegatedSubhandlers(body: string, prefix: string): string[] {
  const re = new RegExp(`perform\\s+(?:public\\.)?(${prefix}[a-z0-9_]+)`, 'gi');
  return [...new Set([...body.matchAll(re)].map((m) => m[1].toLowerCase()))];
}

function extractReferencedTables(body: string): string[] {
  return [
    ...new Set(
      [...body.matchAll(/\bfrom\s+(?:public\.)?([a-z0-9_]+)/gi)]
        .map((m) => m[1].toLowerCase())
        .filter((t) => t !== 'unnest'),
    ),
  ];
}

describe('migration function-redefinition diff guard', () => {
  const byFn = extractFunctionVersions();

  it('preserves SECURITY DEFINER and SET search_path across every function redefinition', () => {
    const regressions: string[] = [];
    for (const [name, versions] of byFn.entries()) {
      if (versions.length < 2) continue;
      for (let i = 1; i < versions.length; i += 1) {
        const prev = versions[i - 1];
        const cur = versions[i];
        if (prev.isDefiner && !cur.isDefiner) {
          regressions.push(`${name}: dropped SECURITY DEFINER between ${prev.file} and ${cur.file}`);
        }
        if (prev.hasSearchPath && !cur.hasSearchPath) {
          regressions.push(`${name}: dropped SET search_path between ${prev.file} and ${cur.file}`);
        }
        if (cur.isDefiner && !cur.hasSearchPath) {
          regressions.push(`${name}: SECURITY DEFINER without SET search_path in ${cur.file}`);
        }
      }
    }
    assert.deepEqual(regressions, [], regressions.join('\n'));
  });

  it('keeps setup_health() probe tuples and caller guard strictly monotonic across redefinitions', () => {
    const versions = byFn.get('setup_health') ?? [];
    assert.ok(versions.length >= 2, 'Expected multiple setup_health() revisions');

    const probesForVersion = (v: FunctionVersion): Set<string> => {
      if (/\bfrom\s+(?:public\.)?setup_health_probes\b/i.test(v.body)) {
        const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, v.file), 'utf8');
        return new Set(extractSetupHealthProbes(sql));
      }
      return new Set(extractSetupHealthProbes(v.body));
    };

    for (let i = 1; i < versions.length; i += 1) {
      const prev = versions[i - 1];
      const cur = versions[i];
      const prevProbes = probesForVersion(prev);
      const curProbes = probesForVersion(cur);
      assert.ok(prevProbes.size > 0, `Could not parse setup_health() probes in ${prev.file}`);

      // Table-driven redefinitions after 082 only need to check inline probes if the migration itself
      // seeds setup_health_probes; any migration redefining setup_health() must keep reading setup_health_probes
      // and must never delete rows from it.
      if (/\bfrom\s+(?:public\.)?setup_health_probes\b/i.test(cur.body)) {
        const curSql = fs.readFileSync(path.join(MIGRATIONS_DIR, cur.file), 'utf8');
        assert.doesNotMatch(
          curSql,
          /\b(?:delete\s+from|truncate)\s+(?:public\.)?setup_health_probes\b/i,
          `${cur.file} must not delete or truncate setup_health_probes`,
        );
        if (curProbes.size > 0 || !/\bfrom\s+(?:public\.)?setup_health_probes\b/i.test(prev.body)) {
          const dropped = [...prevProbes].filter((p) => !curProbes.has(p));
          assert.deepEqual(
            dropped,
            [],
            `setup_health() in ${cur.file} dropped probes from ${prev.file}: ${dropped.join(', ')}`,
          );
        }
      } else {
        const dropped = [...prevProbes].filter((p) => !curProbes.has(p));
        assert.deepEqual(
          dropped,
          [],
          `setup_health() in ${cur.file} dropped probes from ${prev.file}: ${dropped.join(', ')}`,
        );
      }

      // Once migration 073 added the admin caller guard, every subsequent redefinition must retain it.
      if (prev.migrationNum >= 73) {
        assert.match(
          cur.body,
          /Only admins can view setup health/i,
          `setup_health() in ${cur.file} dropped the admin caller guard introduced in 073`,
        );
      }
    }
  });

  it('keeps validate_daily_activity_site() validation rules monotonic across redefinitions', () => {
    const versions = byFn.get('validate_daily_activity_site') ?? [];
    assert.ok(versions.length >= 2, 'Expected multiple validate_daily_activity_site() revisions');

    for (let i = 1; i < versions.length; i += 1) {
      const prev = versions[i - 1];
      const cur = versions[i];
      const prevRaises = new Set(extractRaiseMessages(prev.body));
      const curRaises = new Set(extractRaiseMessages(cur.body));
      const dropped = [...prevRaises].filter((msg) => !curRaises.has(msg));
      assert.deepEqual(
        dropped,
        [],
        `validate_daily_activity_site() in ${cur.file} dropped rules from ${prev.file}:\n${dropped.join('\n')}`,
      );
    }
  });

  it('keeps core security trigger guards monotonic once hardened', () => {
    const guardedTriggers: Array<{ name: string; baselineMigration: number }> = [
      { name: 'touch_daily_activities_updated_at', baselineMigration: 43 },
      { name: 'guard_dept_head_real_log_changes', baselineMigration: 43 },
      { name: 'guard_accomplishment_report_integrity', baselineMigration: 58 },
      { name: 'enforce_operator_pm_update', baselineMigration: 25 },
      { name: 'guard_pavia_daily_reading_row', baselineMigration: 46 },
    ];

    for (const spec of guardedTriggers) {
      const versions = (byFn.get(spec.name) ?? []).filter((v) => v.migrationNum >= spec.baselineMigration);
      assert.ok(versions.length >= 1, `Expected ${spec.name} at or after migration ${spec.baselineMigration}`);
      for (let i = 1; i < versions.length; i += 1) {
        const prev = versions[i - 1];
        const cur = versions[i];
        const prevRaises = new Set(extractRaiseMessages(prev.body));
        const curRaises = new Set(extractRaiseMessages(cur.body));
        // 104 deliberately tightens the late-entry window from 14 days to 3, which rewords that one guard.
        const reworded = cur.file.startsWith('104_') ? 'within the last 14 days' : null;
        const dropped = [...prevRaises].filter((msg) => !curRaises.has(msg) && !(reworded && msg.includes(reworded)));
        assert.deepEqual(
          dropped,
          [],
          `${spec.name}() in ${cur.file} dropped RAISE EXCEPTION guards from ${prev.file}:\n${dropped.join('\n')}`,
        );
      }
    }
  });

  it('keeps sync_consumable_inventory_from_activity() sub-handlers and activity_media_is_referenced() tables monotonic', () => {
    const invVersions = (byFn.get('sync_consumable_inventory_from_activity') ?? []).filter(
      (v) => v.migrationNum >= 49,
    );
    assert.ok(invVersions.length >= 2, 'Expected modular sync_consumable_inventory_from_activity() revisions >= 049');
    for (let i = 1; i < invVersions.length; i += 1) {
      const prev = invVersions[i - 1];
      const cur = invVersions[i];
      const prevHandlers = extractDelegatedSubhandlers(prev.body, 'sync_consumable_');
      const curHandlers = new Set(extractDelegatedSubhandlers(cur.body, 'sync_consumable_'));
      const dropped = prevHandlers.filter((h) => !curHandlers.has(h));
      assert.deepEqual(
        dropped,
        [],
        `sync_consumable_inventory_from_activity() in ${cur.file} dropped sub-handlers from ${prev.file}: ${dropped.join(', ')}`,
      );
    }

    const mediaVersions = byFn.get('activity_media_is_referenced') ?? [];
    assert.ok(mediaVersions.length >= 2, 'Expected multiple activity_media_is_referenced() revisions');
    for (let i = 1; i < mediaVersions.length; i += 1) {
      const prev = mediaVersions[i - 1];
      const cur = mediaVersions[i];
      const prevTables = extractReferencedTables(prev.body);
      const curTables = new Set(extractReferencedTables(cur.body));
      const dropped = prevTables.filter((t) => !curTables.has(t));
      assert.deepEqual(
        dropped,
        [],
        `activity_media_is_referenced() in ${cur.file} dropped photo-reference tables from ${prev.file}: ${dropped.join(', ')}`,
      );
    }
  });
});
