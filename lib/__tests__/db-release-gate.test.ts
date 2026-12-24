import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describeDbProblem, latestProbedMigration } from '../../scripts/check-db-migrations.mjs';

const ok = (migration: number) => ({ migration, object: 'x', ok: true });

test('blocks a database that is behind, broken or unreadable', () => {
  assert.match(describeDbProblem({ checks: [ok(100)] }, 101), /at migration 100/);
  assert.match(describeDbProblem({ checks: [{ ...ok(101), ok: false }] }, 101), /101:x/);
  assert.match(describeDbProblem(null, 101), /no checks/);
  assert.equal(describeDbProblem({ checks: [ok(101)] }, 101), '');
});

test('every migration from 082 on registers a probe, so the gate can see it', () => {
  const files = fs.readdirSync('supabase/migrations').filter((f) => /^\d{3}_.+\.sql$/.test(f));
  const missing = files.filter(
    (f) => Number(f.slice(0, 3)) >= 82 && !fs.readFileSync(`supabase/migrations/${f}`, 'utf8').includes('setup_health_probes'),
  );
  assert.deepEqual(missing, []);
  assert.equal(latestProbedMigration(), Math.max(...files.map((f) => Number(f.slice(0, 3)))));
});
