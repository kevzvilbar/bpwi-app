import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  getDrawerSections,
  getPrimaryNavItems,
  isDrawerItemActive,
  isPrimaryNavActive,
  resolveActivitiesTab,
  resolveReportsTab,
  resolveWorkspaceMode,
} from '../navigation.ts';

describe('navigation workspace & role helpers', () => {
  it('resolves operator to field workspace and all other roles to ops workspace', () => {
    assert.equal(resolveWorkspaceMode('operator'), 'field');
    for (const role of ['admin', 'manager', 'scheduler', 'viewer', null, undefined, '']) {
      assert.equal(resolveWorkspaceMode(role), 'ops');
    }
  });

  it('builds 5 primary nav tabs for operator and 5 for ops roles', () => {
    const fieldNav = getPrimaryNavItems('operator');
    assert.equal(fieldNav.length, 5);
    assert.deepEqual(
      fieldNav.map((i) => ({ label: i.label, href: i.href })),
      [
        { label: 'Today', href: '/field' },
        { label: 'Activity', href: '/activities' },
        { label: 'PM Plan', href: '/pm' },
        { label: 'Inventory', href: '/inventory' },
        { label: 'Reports', href: '/reports' },
      ],
    );

    for (const role of ['admin', 'manager', 'scheduler', 'viewer']) {
      const opsNav = getPrimaryNavItems(role);
      assert.equal(opsNav.length, 5);
      assert.deepEqual(
        opsNav.map((i) => ({ label: i.label, href: i.href })),
        [
          { label: 'Schedule', href: '/' },
          { label: 'Monitor', href: '/activities' },
          { label: 'PM Plan', href: '/pm' },
          { label: 'Reports', href: '/reports' },
          { label: 'Standby', href: '/call-sheet' },
        ],
      );
    }
  });

  it('builds role-gated drawer sections for operator, delegated operator, manager, admin, scheduler, and viewer', () => {
    const opSections = getDrawerSections({
      role: 'operator',
      isAdmin: false,
      canGenerate: false,
      canApprove: false,
      canVerifyActivity: false,
    });
    assert.deepEqual(
      opSections.map((s) => s.id),
      ['field-work', 'field-reference'],
    );
    assert.deepEqual(
      opSections[0].items.map((i) => i.href),
      ['/field', '/activities?tab=monitor', '/pavia-plant', '/activities?tab=job-orders', '/activities?tab=handovers', '/reports?tab=my'],
    );

    const delegatedOpSections = getDrawerSections({
      role: 'operator',
      isAdmin: false,
      canGenerate: false,
      canApprove: true,
      canVerifyActivity: false,
      pendingRequestsCount: 3,
    });
    assert.deepEqual(
      delegatedOpSections.map((s) => s.id),
      ['field-work', 'field-reference', 'delegated'],
    );
    assert.equal(delegatedOpSections[2].items[0].badgeCount, 3);

    const adminSections = getDrawerSections({
      role: 'admin',
      isAdmin: true,
      canGenerate: true,
      canApprove: true,
      canVerifyActivity: true,
      pendingUsersCount: 2,
      pendingRequestsCount: 4,
      pendingReportsCount: 5,
    });
    assert.deepEqual(
      adminSections.map((s) => s.id),
      ['schedule-field', 'dispatch', 'analytics-reports', 'assets', 'admin'],
    );
    assert.equal(adminSections[4].title, 'Administration');
    assert.deepEqual(
      adminSections[2].items.map((i) => i.id),
      ['ops-reports', 'ops-gen-report', 'ops-pavia', 'ops-kpi', 'ops-water'],
    );
    assert.deepEqual(
      adminSections[4].items.map((i) => i.id),
      ['adm-generate', 'adm-requests', 'adm-org', 'adm-setup'],
    );

    const managerSections = getDrawerSections({
      role: 'manager',
      isAdmin: false,
      canGenerate: false,
      canApprove: false,
      canVerifyActivity: true,
    });
    assert.equal(managerSections[4].title, 'Management');
    assert.deepEqual(
      managerSections[2].items.map((i) => i.id),
      ['ops-reports', 'ops-gen-report', 'ops-pavia', 'ops-kpi', 'ops-water'],
    );
    assert.deepEqual(
      managerSections[4].items.map((i) => i.id),
      ['adm-requests', 'adm-org'],
    );

    const schedulerSections = getDrawerSections({
      role: 'scheduler',
      isAdmin: false,
      canGenerate: true,
      canApprove: false,
      canVerifyActivity: true,
    });
    assert.deepEqual(
      schedulerSections[2].items.map((i) => i.id),
      ['ops-reports', 'ops-pavia', 'ops-kpi', 'ops-water'],
    );
    assert.deepEqual(
      schedulerSections[4].items.map((i) => i.id),
      ['adm-generate', 'adm-org'],
    );

    const viewerSections = getDrawerSections({
      role: 'viewer',
      isAdmin: false,
      canGenerate: false,
      canApprove: false,
      canVerifyActivity: false,
    });
    assert.deepEqual(
      viewerSections.map((s) => s.id),
      ['schedule-field', 'dispatch', 'analytics-reports', 'assets'],
    );
    assert.deepEqual(
      viewerSections[2].items.map((i) => i.id),
      ['ops-reports'],
    );
  });

  it('matches active primary nav and drawer items including ?tab= defaults', () => {
    assert.equal(isPrimaryNavActive({ matchPath: '/' }, '/'), true);
    assert.equal(isPrimaryNavActive({ matchPath: '/' }, '/activities'), false);
    assert.equal(isPrimaryNavActive({ matchPath: '/activities' }, '/activities'), true);

    assert.equal(
      isDrawerItemActive({ matchPath: '/activities', matchTab: 'monitor' }, '/activities', null),
      true,
    );
    assert.equal(
      isDrawerItemActive({ matchPath: '/activities', matchTab: 'water-loss' }, '/activities', null),
      false,
    );
    assert.equal(
      isDrawerItemActive({ matchPath: '/activities', matchTab: 'water-loss' }, '/activities', 'water-loss'),
      true,
    );
    assert.equal(
      isDrawerItemActive({ matchPath: '/reports', matchTab: 'inbox' }, '/reports', null),
      true,
    );
    assert.equal(
      isDrawerItemActive({ matchPath: '/reports', matchTab: 'generate' }, '/reports', 'generate'),
      true,
    );
  });

  it('resolves activities and reports tabs safely with role permissions', () => {
    assert.equal(resolveActivitiesTab('water-loss', true), 'water-loss');
    assert.equal(resolveActivitiesTab('water-loss', false), 'monitor');
    assert.equal(resolveActivitiesTab('pavia-plant', true), 'pavia-plant');
    assert.equal(resolveActivitiesTab('pavia-plant', false), 'pavia-plant');
    assert.equal(resolveActivitiesTab('kpis', false), 'monitor');
    assert.equal(resolveActivitiesTab('job-orders', false), 'job-orders');
    assert.equal(resolveActivitiesTab('bogus', true), 'monitor');

    assert.equal(resolveReportsTab('generate', { canVerify: true, canSubmitReport: false, canReviewRole: true }), 'generate');
    assert.equal(resolveReportsTab('generate', { canVerify: true, canSubmitReport: false, canReviewRole: false }), 'inbox');
    assert.equal(resolveReportsTab(undefined, { canVerify: false, canSubmitReport: true, canReviewRole: false }), 'my');
    assert.equal(resolveReportsTab('my', { canVerify: true, canSubmitReport: false, canReviewRole: true }), 'inbox');
  });

  it('orders mobile shell CSS overrides after desktop hide defaults in globals.css imports', () => {
    const entryPath = resolve(process.cwd(), 'app/globals.css');
    const entry = readFileSync(entryPath, 'utf8');
    const imports = [...entry.matchAll(/@import\s+['"]([^'"]+)['"]\s*;/g)].map((m) => m[1]);
    assert.ok(imports.length >= 5);

    const chunks = imports.map((rel) => {
      const css = readFileSync(resolve(process.cwd(), 'app', rel), 'utf8');
      let depth = 0;
      for (const ch of css) {
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        assert.ok(depth >= 0, `Unmatched closing brace in ${rel}`);
      }
      assert.equal(depth, 0, `Unclosed brace in ${rel}`);
      return css;
    });

    const combined = chunks.join('\n');
    const hideIdx = combined.indexOf('.mobile-topbar-brand,\n.mobile-menu-btn');
    const hideIdxCrlf = combined.indexOf('.mobile-topbar-brand,\r\n.mobile-menu-btn');
    const baseHidePos = hideIdx >= 0 ? hideIdx : hideIdxCrlf;
    const mobileRestorePos = combined.indexOf('@media screen and (max-width: 1024px) {\n  .app-sidebar');
    const mobileRestorePosCrlf = combined.indexOf('@media screen and (max-width: 1024px) {\r\n  .app-sidebar');
    const restorePos = mobileRestorePos >= 0 ? mobileRestorePos : mobileRestorePosCrlf;

    assert.ok(baseHidePos >= 0, 'Expected base mobile topbar hide rule');
    assert.ok(restorePos > baseHidePos, 'Expected <=1024px mobile topbar restore rule AFTER base hide rule');
    assert.match(combined, /\.mb-0\s*\{\s*margin-bottom:\s*0;\s*\}/);
    assert.match(combined, /\.field-tools-collapsible:not\(\.is-open\)/);
  });
});
