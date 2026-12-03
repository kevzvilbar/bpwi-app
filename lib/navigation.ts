import { getScheduleNavHref } from './home-route.ts';

export type WorkspaceMode = 'field' | 'ops';

export type NavIconName =
  | 'schedule'
  | 'tasks'
  | 'activity'
  | 'pm'
  | 'standby'
  | 'reports'
  | 'inventory'
  | 'routes'
  | 'orders'
  | 'handover'
  | 'kpi'
  | 'water'
  | 'requests'
  | 'generate'
  | 'org'
  | 'setup'
  | 'menu'
  | 'close'
  | 'sun'
  | 'moon';

export interface PrimaryNavItem {
  id: string;
  href: string;
  matchPath: string;
  label: string;
  icon: NavIconName;
  badgeKey?: 'pendingReports';
}

export interface DrawerNavItem {
  id: string;
  href: string;
  matchPath: string;
  matchTab?: string;
  label: string;
  badgeCount?: number;
  badgeTone?: 'pending' | 'alert';
}

export interface DrawerSection {
  id: string;
  title: string;
  items: DrawerNavItem[];
}

export interface NavRoleContext {
  role: string;
  isAdmin: boolean;
  canGenerate: boolean;
  canApprove: boolean;
  canVerifyActivity: boolean;
  pendingUsersCount?: number;
  pendingRequestsCount?: number;
  pendingReportsCount?: number;
}

export type ActivitiesTabId = 'monitor' | 'routes' | 'job-orders' | 'handovers' | 'pavia-plant' | 'kpis' | 'water-loss';
export type ReportsTabId = 'my' | 'inbox' | 'generate';

export const NAV_TAB_SYNC_EVENT = 'bpwi-nav-tab-sync';

export function resolveWorkspaceMode(role: string | null | undefined): WorkspaceMode {
  return role === 'operator' ? 'field' : 'ops';
}

export function getPrimaryNavItems(role: string | null | undefined): PrimaryNavItem[] {
  const scheduleHref = getScheduleNavHref(role);
  if (resolveWorkspaceMode(role) === 'field') {
    return [
      { id: 'today', href: '/field', matchPath: '/field', label: 'Today', icon: 'tasks' },
      { id: 'activity', href: '/activities', matchPath: '/activities', label: 'Activity', icon: 'activity' },
      { id: 'reports', href: '/reports', matchPath: '/reports', label: 'Reports', icon: 'reports' },
      { id: 'schedule', href: scheduleHref, matchPath: '/', label: 'Schedule', icon: 'schedule' },
    ];
  }

  return [
    { id: 'schedule', href: scheduleHref, matchPath: '/', label: 'Schedule', icon: 'schedule' },
    { id: 'monitor', href: '/activities', matchPath: '/activities', label: 'Monitor', icon: 'activity' },
    { id: 'pm', href: '/pm', matchPath: '/pm', label: 'PM Plan', icon: 'pm' },
    { id: 'reports', href: '/reports', matchPath: '/reports', label: 'Reports', icon: 'reports', badgeKey: 'pendingReports' },
    { id: 'standby', href: '/call-sheet', matchPath: '/call-sheet', label: 'Standby', icon: 'standby' },
  ];
}

export function getDrawerSections(ctx: NavRoleContext): DrawerSection[] {
  const mode = resolveWorkspaceMode(ctx.role);
  const canReviewReports = ctx.isAdmin || ctx.role === 'manager';
  const canManageRequests = ctx.canApprove || ctx.role === 'manager';
  const canViewOrg = ctx.isAdmin || ctx.role === 'manager' || ctx.role === 'scheduler';

  if (mode === 'field') {
    const sections: DrawerSection[] = [
      {
        id: 'field-work',
        title: 'Field Work',
        items: [
          { id: 'field-tasks', href: '/field', matchPath: '/field', label: "Today's Tasks & Shift" },
          { id: 'field-logs', href: '/activities?tab=monitor', matchPath: '/activities', matchTab: 'monitor', label: 'My Activity Logs' },
          { id: 'field-pavia', href: '/activities?tab=pavia-plant', matchPath: '/activities', matchTab: 'pavia-plant', label: 'Pavia Plant Ops' },
          { id: 'field-jo', href: '/activities?tab=job-orders', matchPath: '/activities', matchTab: 'job-orders', label: 'Job Orders' },
          { id: 'field-ho', href: '/activities?tab=handovers', matchPath: '/activities', matchTab: 'handovers', label: 'Shift Handover' },
          { id: 'field-report', href: '/reports?tab=my', matchPath: '/reports', matchTab: 'my', label: 'My Accomplishment Report' },
        ],
      },
      {
        id: 'field-reference',
        title: 'Reference & Assets',
        items: [
          { id: 'ref-schedule', href: '/?view=roster', matchPath: '/', label: 'Monthly Schedule' },
          { id: 'ref-pm', href: '/pm', matchPath: '/pm', label: 'PM Plan Calendar' },
          { id: 'ref-standby', href: '/call-sheet', matchPath: '/call-sheet', label: 'Standby Call Sheet' },
          { id: 'ref-inventory', href: '/inventory', matchPath: '/inventory', label: 'Consumables Inventory' },
        ],
      },
    ];

    if (ctx.canApprove) {
      sections.push({
        id: 'delegated',
        title: 'Approvals',
        items: [
          {
            id: 'del-requests',
            href: '/requests',
            matchPath: '/requests',
            label: 'Change Requests',
            badgeCount: ctx.pendingRequestsCount,
            badgeTone: 'pending',
          },
        ],
      });
    }

    return sections;
  }

  const sections: DrawerSection[] = [
    {
      id: 'schedule-field',
      title: 'Schedule & Field',
      items: [
        { id: 'ops-schedule', href: '/', matchPath: '/', label: 'Monthly Schedule' },
        { id: 'ops-pm', href: '/pm', matchPath: '/pm', label: 'PM Plan Calendar' },
        { id: 'ops-standby', href: '/call-sheet', matchPath: '/call-sheet', label: 'Standby Call Sheet' },
        { id: 'ops-field', href: '/field', matchPath: '/field', label: 'Field Tasks (Offline View)' },
      ],
    },
    {
      id: 'dispatch',
      title: 'Dispatch & Monitoring',
      items: [
        { id: 'ops-feed', href: '/activities?tab=monitor', matchPath: '/activities', matchTab: 'monitor', label: 'Duty & Activity Feed' },
        { id: 'ops-routes', href: '/activities?tab=routes', matchPath: '/activities', matchTab: 'routes', label: 'Routes & GPS Distance' },
        { id: 'ops-jo', href: '/activities?tab=job-orders', matchPath: '/activities', matchTab: 'job-orders', label: 'Job Orders' },
        { id: 'ops-ho', href: '/activities?tab=handovers', matchPath: '/activities', matchTab: 'handovers', label: 'Shift Handover & Huddle' },
      ],
    },
    {
      id: 'analytics-reports',
      title: 'Analytics & Reports',
      items: [
        {
          id: 'ops-reports',
          href: '/reports',
          matchPath: '/reports',
          matchTab: 'inbox',
          label: 'Accomplishment Reports',
          badgeCount: ctx.pendingReportsCount,
          badgeTone: 'pending',
        },
        ...(canReviewReports
          ? [{ id: 'ops-gen-report', href: '/reports?tab=generate', matchPath: '/reports', matchTab: 'generate', label: 'Generate Employee Report' }]
          : []),
        ...(ctx.canVerifyActivity
          ? [
              { id: 'ops-pavia', href: '/activities?tab=pavia-plant', matchPath: '/activities', matchTab: 'pavia-plant', label: 'Pavia Plant Ops' },
              { id: 'ops-kpi', href: '/activities?tab=kpis', matchPath: '/activities', matchTab: 'kpis', label: 'Employee KPIs & Fuel' },
              { id: 'ops-water', href: '/activities?tab=water-loss', matchPath: '/activities', matchTab: 'water-loss', label: 'Water Loss Tabulation' },
            ]
          : []),
      ],
    },
    {
      id: 'assets',
      title: 'Assets & Inventory',
      items: [{ id: 'ops-inventory', href: '/inventory', matchPath: '/inventory', label: 'Consumables Inventory' }],
    },
  ];

  const adminItems: DrawerNavItem[] = [];
  if (ctx.canGenerate) {
    adminItems.push({ id: 'adm-generate', href: '/generate', matchPath: '/generate', label: 'Generate Schedule' });
  }
  if (canManageRequests) {
    adminItems.push({
      id: 'adm-requests',
      href: '/requests',
      matchPath: '/requests',
      label: 'Change Requests',
      badgeCount: ctx.pendingRequestsCount,
      badgeTone: 'pending',
    });
  }
  if (canViewOrg) {
    adminItems.push({ id: 'adm-org', href: '/org-chart', matchPath: '/org-chart', label: 'Org Chart (Heads & Up)' });
  }
  if (ctx.isAdmin) {
    adminItems.push({
      id: 'adm-setup',
      href: '/operators',
      matchPath: '/operators',
      label: 'Operators, Users & Setup',
      badgeCount: ctx.pendingUsersCount,
      badgeTone: 'alert',
    });
  }

  if (adminItems.length > 0) {
    sections.push({
      id: 'admin',
      title: ctx.isAdmin || ctx.canApprove ? 'Administration' : 'Management',
      items: adminItems,
    });
  }

  return sections;
}

export function isPrimaryNavActive(item: Pick<PrimaryNavItem, 'matchPath'>, pathname: string): boolean {
  if (item.matchPath === '/') return pathname === '/';
  return pathname === item.matchPath || pathname.startsWith(`${item.matchPath}/`);
}

export function isDrawerItemActive(
  item: Pick<DrawerNavItem, 'matchPath' | 'matchTab'>,
  pathname: string,
  activeTab: string | null,
): boolean {
  const pathMatches =
    item.matchPath === '/' ? pathname === '/' : pathname === item.matchPath || pathname.startsWith(`${item.matchPath}/`);
  if (!pathMatches) return false;
  if (!item.matchTab) return true;
  if (activeTab !== null) return activeTab === item.matchTab;
  if (item.matchPath === '/activities') return item.matchTab === 'monitor';
  if (item.matchPath === '/reports') return item.matchTab === 'inbox' || item.matchTab === 'my';
  return false;
}

export function resolveActivitiesTab(rawTab: string | null | undefined, canVerifyActivity: boolean): ActivitiesTabId {
  const valid: ActivitiesTabId[] = [
    'monitor',
    'routes',
    'job-orders',
    'handovers',
    'pavia-plant',
    ...(canVerifyActivity ? (['kpis', 'water-loss'] as const) : []),
  ];
  if (rawTab && (valid as readonly string[]).includes(rawTab)) {
    return rawTab as ActivitiesTabId;
  }
  return 'monitor';
}

export function resolveReportsTab(
  rawTab: string | null | undefined,
  opts: { canVerify: boolean; canSubmitReport: boolean; canReviewRole: boolean },
): ReportsTabId {
  const allowed: ReportsTabId[] = [];
  if (opts.canVerify) allowed.push('inbox');
  if (opts.canVerify && opts.canReviewRole) allowed.push('generate');
  if (opts.canSubmitReport || !opts.canVerify) allowed.push('my');

  if (rawTab && (allowed as readonly string[]).includes(rawTab)) {
    return rawTab as ReportsTabId;
  }
  return opts.canVerify || !opts.canSubmitReport ? 'inbox' : 'my';
}
