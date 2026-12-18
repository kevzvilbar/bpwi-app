import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { describeSchemaHealth } from '../../setup-health.ts';
import { createRunAs, type SqlIntegrationContext } from './context.ts';

async function snapshot(db: PGlite) {
  const { rows } = await db.query<{ source: string; id: string; digest: string }>(`
    select 'operators' as source, id, md5(to_jsonb(o)::text) as digest from operators o
    union all select 'user_profiles', id, md5(to_jsonb(u)::text) from user_profiles u
    union all select 'daily_activities', id, md5(to_jsonb(a)::text) from daily_activities a
    order by source, id
  `);
  return rows;
}

/** Exercise an actual local database archive, without replaying migrations on the restored copy. */
export async function runRecoveryDrill({ db, orgId, adminId }: SqlIntegrationContext) {
  const expected = await snapshot(db);
  for (const table of ['operators', 'user_profiles', 'daily_activities']) {
    assert.ok(expected.some(row => row.source === table), `Missing recovery fixture for ${table}`);
  }
  const archive = await db.dumpDataDir('none');
  const restored = new PGlite({ loadDataDir: archive, extensions: { pgcrypto } });
  try {
    assert.deepEqual(await snapshot(restored), expected);
    const runAs = createRunAs(restored);
    await runAs(adminId, async () => {
      const { rows } = await restored.query<{ health: unknown }>('select setup_health() as health');
      assert.equal(describeSchemaHealth(rows[0].health), null);
      await restored.query(
        'insert into operators (organization_id, full_name) values ($1, $2)',
        [orgId, 'Synthetic recovery drill'],
      );
    }, true);
    assert.equal((await snapshot(restored)).length, expected.length + 1);
    assert.deepEqual(await snapshot(db), expected, 'Restored writes must stay isolated from the source');
  } finally {
    await restored.close();
  }
}
