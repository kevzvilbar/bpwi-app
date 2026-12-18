import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { rolesChecked, usesCallerIdentity, writesData } from './sql-integration/definer-roles.ts';

describe('rolesChecked', () => {
  it('reads an in-list, a negated list, and a single comparison', () => {
    assert.deepEqual(rolesChecked(`if current_role_name() not in ('admin', 'manager') then raise exception 'x'; end if;`), ['admin', 'manager']);
    assert.deepEqual(rolesChecked(`if v_role not in ('admin', 'scheduler', 'manager') then`), ['admin', 'manager', 'scheduler']);
    assert.deepEqual(rolesChecked(`if current_role_name() is distinct from 'admin' then`), ['admin']);
    assert.deepEqual(rolesChecked(`if current_role_name() = 'viewer' then`), ['viewer']);
  });

  it('sees a coalesce-wrapped role variable and ignores service_role', () => {
    assert.deepEqual(rolesChecked(`if coalesce(v_caller_role, '') not in ('admin', 'manager', 'scheduler') and not v_can then`), ['admin', 'manager', 'scheduler']);
    assert.deepEqual(rolesChecked(`if coalesce(auth.role(), '') = 'service_role' or current_role_name() = 'admin' then`), ['admin']);
  });

  it('finds nothing in a function with no role check', () => {
    assert.deepEqual(rolesChecked(`select auth.uid()`), []);
  });

  it('would flag the scheduler that 087 let into the bulk RPC', () => {
    const before = `if v_uid is null or v_org_id is null or v_role not in ('admin', 'scheduler', 'manager') then`;
    const after = `if v_uid is null or v_org_id is null or v_role not in ('admin', 'manager') then`;
    assert.ok(rolesChecked(before).includes('scheduler'));
    assert.ok(!rolesChecked(after).includes('scheduler'));
  });
});

describe('usesCallerIdentity / writesData', () => {
  it('detects auth.uid() and writing statements', () => {
    assert.equal(usesCallerIdentity('where user_id = auth.uid()'), true);
    assert.equal(usesCallerIdentity('select 1'), false);
    assert.equal(writesData('insert into t values (1)'), true);
    assert.equal(writesData('update public.t set a = 1'), true);
    assert.equal(writesData('select 1'), false);
  });
});
