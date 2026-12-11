import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assignUserToOrgPositionRpc,
  deleteOrgPosition,
  restructureOrgPositions,
  saveOrgPosition,
  type OrgChartMutationClient,
} from '../org-chart-api.ts';
import { ORG_POSITION_COLUMNS } from '../query-columns.ts';

function makeClient(overrides?: {
  rpcError?: string;
  rpcData?: unknown;
  selectError?: string;
  selectData?: unknown[];
  saveError?: string;
  deleteError?: string;
}) {
  const calls: Array<{ op: string; args: unknown }> = [];
  const client: OrgChartMutationClient = {
    async rpc(fn, args) {
      calls.push({ op: `rpc:${fn}`, args });
      if (overrides?.rpcError) return { data: null, error: { message: overrides.rpcError } };
      return { data: overrides?.rpcData ?? { moved_count: 2 }, error: null };
    },
    from(table) {
      return {
        select(cols) {
          calls.push({ op: `select:${table}`, args: cols });
          return {
            eq(col, val) {
              calls.push({ op: `eq:${col}`, args: val });
              return {
                async order(orderCol) {
                  calls.push({ op: `order:${orderCol}`, args: null });
                  if (overrides?.selectError) return { data: null, error: { message: overrides.selectError } };
                  return { data: overrides?.selectData ?? [], error: null };
                },
              };
            },
          };
        },
        insert(payload) {
          return {
            select(cols) {
              calls.push({ op: `insert:${table}`, args: { cols, payload } });
              return {
                async single() {
                  if (overrides?.saveError) return { data: null, error: { message: overrides.saveError } };
                  return { data: { id: 'new-1', ...payload }, error: null };
                },
              };
            },
          };
        },
        update(payload) {
          return {
            eq(col, val) {
              return {
                select(cols) {
                  calls.push({ op: `update:${table}`, args: { col, val, cols, payload } });
                  return {
                    async single() {
                      if (overrides?.saveError) return { data: null, error: { message: overrides.saveError } };
                      return { data: { id: val, ...payload }, error: null };
                    },
                  };
                },
              };
            },
          };
        },
        delete() {
          return {
            async eq(col, val) {
              calls.push({ op: `delete:${table}`, args: { col, val } });
              return { error: overrides?.deleteError ? { message: overrides.deleteError } : null };
            },
          };
        },
      };
    },
  };
  return { client, calls };
}

describe('org-chart-api', () => {
  it('restructureOrgPositions invokes atomic RPC and refreshes with explicit columns', async () => {
    const { client, calls } = makeClient({
      rpcData: { moved_count: 3, secondary_moved_count: 1, archived_source: true },
      selectData: [{ id: 'pos-target', title: 'Ops Head' }],
    });
    const res = await restructureOrgPositions(client, {
      orgId: 'org-1',
      sourceId: 'pos-src',
      targetId: 'pos-target',
      archiveSource: true,
    });
    assert.equal(res.error, null);
    assert.equal(res.movedCount, 3);
    assert.equal(res.positions?.length, 1);
    assert.deepEqual(calls[0], {
      op: 'rpc:restructure_org_positions',
      args: { p_source_id: 'pos-src', p_target_id: 'pos-target', p_archive_source: true },
    });
    assert.equal(calls[1].op, 'select:org_positions');
    assert.equal(calls[1].args, ORG_POSITION_COLUMNS);
  });

  it('restructureOrgPositions stops and returns error if RPC fails without refreshing', async () => {
    const { client, calls } = makeClient({ rpcError: 'Only admins can restructure org chart positions' });
    const res = await restructureOrgPositions(client, {
      orgId: 'org-1',
      sourceId: 'pos-src',
      targetId: 'pos-target',
      archiveSource: true,
    });
    assert.match(res.error ?? '', /Only admins/);
    assert.equal(res.positions, null);
    assert.equal(calls.length, 1);
  });

  it('assignUserToOrgPositionRpc calls assign_user_to_position with null for vacate', async () => {
    const { client, calls } = makeClient();
    const res = await assignUserToOrgPositionRpc(client, 'user-1', '');
    assert.equal(res.error, null);
    assert.deepEqual(calls[0], {
      op: 'rpc:assign_user_to_position',
      args: { p_user_id: 'user-1', p_position_id: null },
    });
  });

  it('assignUserToOrgPositionRpc surfaces RPC errors', async () => {
    const { client } = makeClient({ rpcError: 'Position not found in organization' });
    const res = await assignUserToOrgPositionRpc(client, 'user-1', 'bad-pos');
    assert.equal(res.error, 'Position not found in organization');
  });

  it('saveOrgPosition and deleteOrgPosition use explicit columns and surface errors', async () => {
    const { client, calls } = makeClient();
    const saved = await saveOrgPosition(client, { title: 'Leadman' });
    assert.equal(saved.error, null);
    assert.equal((calls[0].args as { cols: string }).cols, ORG_POSITION_COLUMNS);

    const del = await deleteOrgPosition(client, 'pos-1');
    assert.equal(del.error, null);
  });
});
