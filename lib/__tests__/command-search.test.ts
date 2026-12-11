import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuickActionCommands,
  buildSearchCommandItems,
  filterAndRankCommands,
} from '../command-search.ts';

describe('command-search helpers', () => {
  it('builds role-aware quick actions including Analytics and asset-edit gating', () => {
    const adminActions = buildQuickActionCommands({
      role: 'admin',
      isAdmin: true,
      canEdit: true,
      canApprove: true,
      canGenerate: true,
      canVerifyActivity: true,
    });
    assert.ok(adminActions.some((a) => a.href === '/sites'));
    assert.ok(adminActions.some((a) => a.href === '/sites?tab=locations'));
    assert.ok(adminActions.some((a) => a.href === '/sites?tab=gensets'));
    assert.ok(adminActions.some((a) => a.href === '/org-chart'));
    assert.ok(adminActions.some((a) => a.href === '/operators'));
    assert.ok(adminActions.some((a) => a.href === '/analytics?tab=kpis'));
    assert.ok(adminActions.some((a) => a.href === '/analytics?tab=water-loss'));

    // Ungranted manager sees Org Chart and Analytics, but NOT Manage Sites or Manage Gensets
    const ungrantedManagerActions = buildQuickActionCommands({
      role: 'manager',
      isAdmin: false,
      canEdit: false,
      canApprove: false,
      canGenerate: false,
      canVerifyActivity: true,
    });
    assert.ok(ungrantedManagerActions.some((a) => a.href === '/org-chart'));
    assert.ok(ungrantedManagerActions.some((a) => a.href === '/analytics?tab=kpis'));
    assert.equal(ungrantedManagerActions.some((a) => a.href === '/sites?tab=locations'), false);
    assert.equal(ungrantedManagerActions.some((a) => a.href === '/sites?tab=gensets'), false);

    // Granted manager sees Manage Sites & Manage Gensets
    const grantedManagerActions = buildQuickActionCommands({
      role: 'manager',
      isAdmin: false,
      canEdit: true,
      canApprove: false,
      canGenerate: false,
      canVerifyActivity: true,
    });
    assert.ok(grantedManagerActions.some((a) => a.href === '/sites?tab=locations'));
    assert.ok(grantedManagerActions.some((a) => a.href === '/sites?tab=gensets'));

    const opActions = buildQuickActionCommands({
      role: 'operator',
      isAdmin: false,
      canEdit: false,
      canApprove: false,
      canGenerate: false,
      canVerifyActivity: false,
    });
    assert.ok(opActions.some((a) => a.href === '/field'));
    assert.equal(opActions.some((a) => a.href === '/operators'), false);
    assert.equal(opActions.some((a) => a.href === '/analytics?tab=water-loss'), false);
    assert.equal(opActions.some((a) => a.href === '/sites?tab=gensets'), false);
  });

  it('indexes sites, operators, and job orders and ranks prefix matches first', () => {
    const items = buildSearchCommandItems({
      sites: [
        { name: 'Well 4 BAR', stationCode: 'FD' },
        { name: 'Pavia Plant', stationCode: 'PL' },
      ],
      operators: [
        { id: 'op-1', full_name: 'Juan Dela Cruz', position: 'Senior Operator', default_station: 'PL' },
      ],
      jobOrders: [
        { id: 'jo-1', jo_number: 'JO-202612-001', title: 'Replace Valve Well 4', site_or_well: 'Well 4 BAR', status: 'in_progress', priority: 'high' },
      ],
    });

    const groups = filterAndRankCommands(items, 'well 4');
    assert.equal(groups.length, 2);
    assert.equal(groups[0].category, 'sites');
    assert.equal(groups[0].items[0].href, '/sites/Well%204%20BAR');
    assert.equal(groups[1].category, 'job_orders');
    assert.equal(groups[1].items[0].badge, 'High');

    const opGroups = filterAndRankCommands(items, 'juan');
    assert.equal(opGroups[0].category, 'operators');
    assert.equal(opGroups[0].items[0].href, '/activities?op=op-1');
  });
});
