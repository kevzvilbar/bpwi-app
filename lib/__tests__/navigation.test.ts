import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  getDrawerSections,
  getPrimaryNavItems,
  isDrawerItemActive,
  isPrimaryNavActive,
  resolveActivitiesLegacyRedirect,
  resolveActivitiesTab,
  resolveAnalyticsTab,
  resolveReportsTab,
  resolveWorkspaceMode,
} from '../navigation.ts';
import {
  getDefaultTabForSetupGroup,
  getSetupGroupForTab,
  getTabsForSetupGroup,
  SETUP_GROUPS,
  shouldShowSetupSubTabs,
} from '../setup-tabs.ts';

describe('navigation workspace & role helpers', () => {
  it('resolves operator to field workspace and all other roles to ops workspace', () => {
    assert.equal(resolveWorkspaceMode('operator'), 'field');
    for (const role of ['admin', 'manager', 'scheduler', 'viewer', null, undefined, '']) {
      assert.equal(resolveWorkspaceMode(role), 'ops');
    }
  });

  it('builds 5 primary nav tabs for operator and 5 for ops roles (with Sites replacing Standby)', () => {
    const fieldNav = getPrimaryNavItems('operator');
    assert.equal(fieldNav.length, 5);
    assert.deepEqual(
      fieldNav.map((i) => ({ label: i.label, href: i.href })),
      [
        { label: 'Today', href: '/field' },
        { label: 'Activities', href: '/activities' },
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
          { label: 'Activities', href: '/activities' },
          { label: 'Sites', href: '/sites' },
          { label: 'PM Plan', href: '/pm' },
          { label: 'Reports', href: '/reports' },
        ],
      );
    }
  });

  it('builds role-gated 4-group office sidebar and preserves field operator drawer sections', () => {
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
      ['/field', '/activities', '/pavia-plant', '/reports', '/incidents'],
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
      adminSections.map((s) => ({ id: s.id, title: s.title })),
      [
        { id: 'daily', title: 'Daily Operations' },
        { id: 'assets', title: 'Assets & Maintenance' },
        { id: 'reports', title: 'Reports & Analytics' },
        { id: 'team', title: 'Team & Setup' },
      ],
    );
    assert.deepEqual(
      adminSections[0].items.map((i) => i.id),
      ['ops-monitor', 'ops-schedule', 'ops-standby'],
    );
    assert.deepEqual(
      adminSections[1].items.map((i) => i.id),
      ['ops-sites', 'ops-pavia', 'ops-pm', 'ops-inventory'],
    );
    assert.deepEqual(
      adminSections[2].items.map((i) => i.id),
      ['ops-reports', 'ops-incidents', 'ops-nwrb', 'ops-analytics'],
    );
    assert.deepEqual(
      adminSections[3].items.map((i) => i.id),
      ['adm-generate', 'adm-requests', 'adm-org', 'adm-setup'],
    );

    const managerSections = getDrawerSections({
      role: 'manager',
      isAdmin: false,
      canGenerate: false,
      canApprove: false,
      canVerifyActivity: true,
    });
    assert.equal(managerSections[3].title, 'Team & Setup');
    assert.deepEqual(
      managerSections[2].items.map((i) => i.id),
      ['ops-reports', 'ops-incidents', 'ops-nwrb', 'ops-analytics'],
    );
    assert.deepEqual(
      managerSections[3].items.map((i) => i.id),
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
      schedulerSections[3].items.map((i) => i.id),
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
      ['daily', 'assets', 'reports'],
    );
    assert.deepEqual(
      viewerSections[2].items.map((i) => i.id),
      ['ops-reports', 'ops-incidents', 'ops-nwrb'],
    );
  });

  it('matches active primary nav and drawer items including ?tab= defaults', () => {
    assert.equal(isPrimaryNavActive({ matchPath: '/' }, '/'), true);
    assert.equal(isPrimaryNavActive({ matchPath: '/' }, '/activities'), false);
    assert.equal(isPrimaryNavActive({ matchPath: '/activities' }, '/activities'), true);
    assert.equal(isPrimaryNavActive({ matchPath: '/activities' }, '/activities/pressure'), true);
    assert.equal(isPrimaryNavActive({ matchPath: '/sites' }, '/sites/Well%201'), true);

    assert.equal(
      isDrawerItemActive({ matchPath: '/activities', matchTab: 'monitor' }, '/activities', null),
      true,
    );
    assert.equal(
      isDrawerItemActive({ matchPath: '/analytics', matchTab: 'kpis' }, '/analytics', null),
      true,
    );
    assert.equal(
      isDrawerItemActive({ matchPath: '/analytics', matchTab: 'water-loss' }, '/analytics', 'water-loss'),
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

  it('resolves legacy redirects, 4-tab monitor tabs, analytics tabs, and reports tabs safely', () => {
    // Legacy redirects preserve valid dates and never loop for non-verifiers
    assert.equal(resolveActivitiesLegacyRedirect('pavia-plant', null, false), '/pavia-plant');
    assert.equal(resolveActivitiesLegacyRedirect('pavia-plant', '2026-12-01', true), '/pavia-plant?d=2026-12-01');
    assert.equal(resolveActivitiesLegacyRedirect('pavia-plant', 'not-a-date', true), '/pavia-plant');
    assert.equal(resolveActivitiesLegacyRedirect('kpis', '2026-12-01', true), '/analytics?tab=kpis&d=2026-12-01');
    assert.equal(resolveActivitiesLegacyRedirect('water-loss', '2026-12-01', true), '/analytics?tab=water-loss&d=2026-12-01');
    assert.equal(resolveActivitiesLegacyRedirect('kpis', '2026-12-01', false), null);
    assert.equal(resolveActivitiesLegacyRedirect('water-loss', '2026-12-01', false), null);
    assert.equal(resolveActivitiesLegacyRedirect('job-orders', '2026-12-01', true), null);

    // Four sections use query tabs. Pressure has its own nested route.
    assert.equal(resolveActivitiesTab('monitor'), 'monitor');
    assert.equal(resolveActivitiesTab('routes'), 'routes');
    assert.equal(resolveActivitiesTab('job-orders'), 'job-orders');
    assert.equal(resolveActivitiesTab('handovers'), 'handovers');
    assert.equal(resolveActivitiesTab('pavia-plant'), 'monitor');
    assert.equal(resolveActivitiesTab('kpis'), 'monitor');
    assert.equal(resolveActivitiesTab('water-loss'), 'monitor');
    assert.equal(resolveActivitiesTab('bogus'), 'monitor');

    // Analytics tabs
    assert.equal(resolveAnalyticsTab(undefined), 'kpis');
    assert.equal(resolveAnalyticsTab('kpis'), 'kpis');
    assert.equal(resolveAnalyticsTab('water-loss'), 'water-loss');
    assert.equal(resolveAnalyticsTab('bogus'), 'kpis');

    // Reports tabs
    assert.equal(resolveReportsTab('generate', { canVerify: true, canSubmitReport: false, canReviewRole: true }), 'generate');
    assert.equal(resolveReportsTab('generate', { canVerify: true, canSubmitReport: false, canReviewRole: false }), 'inbox');
    assert.equal(resolveReportsTab(undefined, { canVerify: false, canSubmitReport: true, canReviewRole: false }), 'my');
    assert.equal(resolveReportsTab('my', { canVerify: true, canSubmitReport: false, canReviewRole: true }), 'inbox');
  });

  it('maps Setup groups and hides the second tab row when a group has <= 1 tab', () => {
    assert.deepEqual(
      SETUP_GROUPS.map((g) => ({ id: g.id, label: g.label, tabs: g.tabs })),
      [
        { id: 'people', label: 'People', tabs: ['operators', 'heads'] },
        { id: 'scheduling', label: 'Scheduling', tabs: ['shifts', 'areas', 'holidays'] },
        { id: 'access', label: 'Access & Audit', tabs: ['users', 'audit'] },
      ],
    );
    assert.equal(getSetupGroupForTab('operators'), 'people');
    assert.equal(getSetupGroupForTab('heads'), 'people');
    assert.equal(getSetupGroupForTab('shifts'), 'scheduling');
    assert.equal(getSetupGroupForTab('areas'), 'scheduling');
    assert.equal(getSetupGroupForTab('holidays'), 'scheduling');
    assert.equal(getSetupGroupForTab('users'), 'access');
    assert.equal(getSetupGroupForTab('audit'), 'access');
    assert.equal(getDefaultTabForSetupGroup('scheduling'), 'shifts');
    assert.equal(getDefaultTabForSetupGroup('access'), 'users');
    assert.equal(shouldShowSetupSubTabs(getTabsForSetupGroup('access')), true);
    assert.equal(shouldShowSetupSubTabs(['audit']), false);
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
    const hideIdx = combined.indexOf('.mobile-topbar-brand,\n.mobile-avatar-btn');
    const hideIdxCrlf = combined.indexOf('.mobile-topbar-brand,\r\n.mobile-avatar-btn');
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

describe('Pavia open-remark badge', () => {
  const ctx = (over: Partial<Parameters<typeof getDrawerSections>[0]> = {}) => ({
    role: 'manager',
    isAdmin: false,
    canGenerate: false,
    canApprove: false,
    canVerifyActivity: true,
    ...over,
  });
  const paviaItem = (sections: ReturnType<typeof getDrawerSections>) =>
    sections.flatMap((s) => s.items).find((i) => i.id === 'ops-pavia');

  it('puts the open-remark count on the Pavia Plant Ops drawer item for Heads/Admins', () => {
    const item = paviaItem(getDrawerSections(ctx({ pendingPaviaRemarksCount: 3 })));
    assert.equal(item?.badgeCount, 3);
    assert.equal(item?.badgeTone, 'alert');
  });

  it('shows no badge when nothing is open', () => {
    assert.ok(!paviaItem(getDrawerSections(ctx({ pendingPaviaRemarksCount: 0 })))?.badgeCount);
  });
});
