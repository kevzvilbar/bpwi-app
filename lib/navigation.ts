import { getScheduleNavHref } from './home-route.ts';

export type WorkspaceMode = 'field' | 'ops';

export type NavIconName =
  | 'schedule'
  | 'tasks'
  | 'activity'
  | 'sites'
  | 'pm'
  | 'standby'
  | 'reports'
  | 'incident'
  | 'inventory'
  | 'routes'
  | 'orders'
  | 'handover'
  | 'kpi'
  | 'water'
  | 'plant'
  | 'requests'
  | 'generate'
  | 'org'
  | 'setup'
  | 'panel-left'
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
  icon?: NavIconName;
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
  pendingIncidentsCount?: number;
  /** Confirmed Pavia meter remarks still open (Heads/Admins only; 0 for everyone else). */
  pendingPaviaRemarksCount?: number;
}

export type ActivitiesTabId = 'monitor' | 'routes' | 'job-orders' | 'handovers';
export type AnalyticsTabId = 'kpis' | 'water-loss';
export type ReportsTabId = 'my' | 'inbox' | 'generate';

export const NAV_TAB_SYNC_EVENT = 'bpwi-nav-tab-sync';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function resolveWorkspaceMode(role: string | null | undefined): WorkspaceMode {
  return role === 'operator' ? 'field' : 'ops';
}

export function getPrimaryNavItems(role: string | null | undefined): PrimaryNavItem[] {
  if (resolveWorkspaceMode(role) === 'field') {
    return [
      { id: 'today', href: '/field', matchPath: '/field', label: 'Today', icon: 'tasks' },
      { id: 'activity', href: '/activities', matchPath: '/activities', label: 'Activities', icon: 'activity' },
      { id: 'pm', href: '/pm', matchPath: '/pm', label: 'PM Plan', icon: 'pm' },
      { id: 'inventory', href: '/inventory', matchPath: '/inventory', label: 'Inventory', icon: 'inventory' },
      { id: 'reports', href: '/reports', matchPath: '/reports', label: 'Reports', icon: 'reports' },
    ];
  }

  const scheduleHref = getScheduleNavHref(role);
  return [
    { id: 'schedule', href: scheduleHref, matchPath: '/', label: 'Schedule', icon: 'schedule' },
    { id: 'monitor', href: '/activities', matchPath: '/activities', label: 'Activities', icon: 'activity' },
    { id: 'sites', href: '/sites', matchPath: '/sites', label: 'Sites', icon: 'sites' },
    { id: 'pm', href: '/pm', matchPath: '/pm', label: 'PM Plan', icon: 'pm' },
    { id: 'reports', href: '/reports', matchPath: '/reports', label: 'Reports', icon: 'reports', badgeKey: 'pendingReports' },
  ];
}

export function getDrawerSections(ctx: NavRoleContext): DrawerSection[] {
  const mode = resolveWorkspaceMode(ctx.role);
  const canManageRequests = ctx.canApprove || ctx.role === 'manager';
  const canViewOrg = ctx.isAdmin || ctx.role === 'manager' || ctx.role === 'scheduler';

  if (mode === 'field') {
    const sections: DrawerSection[] = [
      {
        id: 'field-work',
        title: 'Field Work',
        items: [
          { id: 'field-tasks', href: '/field', matchPath: '/field', label: 'Today', icon: 'tasks' },
          { id: 'field-logs', href: '/activities', matchPath: '/activities', label: 'Activities', icon: 'activity' },
          { id: 'field-pressure', href: '/pressure', matchPath: '/pressure', label: 'Pressure Monitor', icon: 'activity' },
          { id: 'field-pavia', href: '/pavia-plant', matchPath: '/pavia-plant', label: 'Pavia Plant Ops', icon: 'plant' },
          { id: 'field-report', href: '/reports', matchPath: '/reports', label: 'Reports', icon: 'reports' },
          { id: 'field-incidents', href: '/incidents', matchPath: '/incidents', label: 'Incident Reports', icon: 'incident' },
        ],
      },
      {
        id: 'field-reference',
        title: 'Reference & Assets',
        items: [
          { id: 'ref-schedule', href: '/?view=roster', matchPath: '/', label: 'Schedule', icon: 'schedule' },
          { id: 'ref-pm', href: '/pm', matchPath: '/pm', label: 'PM Plan', icon: 'pm' },
          { id: 'ref-sites', href: '/sites', matchPath: '/sites', label: 'Sites & Wells', icon: 'sites' },
          { id: 'ref-standby', href: '/call-sheet', matchPath: '/call-sheet', label: 'Standby Call Sheet', icon: 'standby' },
          { id: 'ref-inventory', href: '/inventory', matchPath: '/inventory', label: 'Consumables Inventory', icon: 'inventory' },
          { id: 'ref-nwrb', href: '/nwrb', matchPath: '/nwrb', label: 'NWRB Extraction', icon: 'water' },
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
            icon: 'requests',
            badgeCount: ctx.pendingRequestsCount,
            badgeTone: 'pending',
          },
        ],
      });
    }

    return sections;
  }

  const reportItems: DrawerNavItem[] = [
    {
      id: 'ops-reports',
      href: '/reports',
      matchPath: '/reports',
      label: 'Reports',
      icon: 'reports',
      badgeCount: ctx.pendingReportsCount,
      badgeTone: 'pending',
    },
    {
      id: 'ops-incidents',
      href: '/incidents',
      matchPath: '/incidents',
      label: 'Incident Reports',
      icon: 'incident',
      badgeCount: ctx.pendingIncidentsCount,
      badgeTone: 'pending',
    },
    { id: 'ops-nwrb', href: '/nwrb', matchPath: '/nwrb', label: 'NWRB Extraction', icon: 'water' },
  ];
  if (ctx.canVerifyActivity) {
    reportItems.push({ id: 'ops-analytics', href: '/analytics', matchPath: '/analytics', label: 'Analytics', icon: 'kpi' });
  }

  const sections: DrawerSection[] = [
    {
      id: 'daily',
      title: 'Daily Operations',
      items: [
        { id: 'ops-monitor', href: '/activities', matchPath: '/activities', label: 'Activities', icon: 'activity' },
        { id: 'ops-schedule', href: '/', matchPath: '/', label: 'Schedule', icon: 'schedule' },
        { id: 'ops-standby', href: '/call-sheet', matchPath: '/call-sheet', label: 'Standby Call Sheet', icon: 'standby' },
      ],
    },
    {
      id: 'assets',
      title: 'Assets & Maintenance',
      items: [
        { id: 'ops-pressure', href: '/pressure', matchPath: '/pressure', label: 'Pressure Monitor', icon: 'activity' },
        { id: 'ops-sites', href: '/sites', matchPath: '/sites', label: 'Sites & Wells', icon: 'sites' },
        {
          id: 'ops-pavia',
          href: '/pavia-plant',
          matchPath: '/pavia-plant',
          label: 'Pavia Plant Ops',
          icon: 'plant',
          badgeCount: ctx.pendingPaviaRemarksCount,
          badgeTone: 'alert',
        },
        { id: 'ops-pm', href: '/pm', matchPath: '/pm', label: 'PM Plan', icon: 'pm' },
        { id: 'ops-inventory', href: '/inventory', matchPath: '/inventory', label: 'Consumables Inventory', icon: 'inventory' },
      ],
    },
    {
      id: 'reports',
      title: 'Reports & Analytics',
      items: reportItems,
    },
  ];

  const teamItems: DrawerNavItem[] = [];
  if (ctx.canGenerate) {
    teamItems.push({ id: 'adm-generate', href: '/generate', matchPath: '/generate', label: 'Generate Schedule', icon: 'generate' });
  }
  if (canManageRequests) {
    teamItems.push({
      id: 'adm-requests',
      href: '/requests',
      matchPath: '/requests',
      label: 'Change Requests',
      icon: 'requests',
      badgeCount: ctx.pendingRequestsCount,
      badgeTone: 'pending',
    });
  }
  if (canViewOrg) {
    teamItems.push({ id: 'adm-org', href: '/org-chart', matchPath: '/org-chart', label: 'Org Chart', icon: 'org' });
  }
  if (ctx.isAdmin) {
    teamItems.push({
      id: 'adm-setup',
      href: '/operators',
      matchPath: '/operators',
      label: 'Operators, Users & Setup',
      icon: 'setup',
      badgeCount: ctx.pendingUsersCount,
      badgeTone: 'alert',
    });
  }

  if (teamItems.length > 0) {
    sections.push({
      id: 'team',
      title: 'Team & Setup',
      items: teamItems,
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
  if (item.matchPath === '/analytics') return item.matchTab === 'kpis';
  if (item.matchPath === '/reports') return item.matchTab === 'inbox' || item.matchTab === 'my';
  return false;
}

export function resolveActivitiesLegacyRedirect(
  rawTab: string | null | undefined,
  rawDate: string | null | undefined,
  canVerifyActivity: boolean,
): string | null {
  const validDate = typeof rawDate === 'string' && ISO_DATE_RE.test(rawDate) ? rawDate : null;
  if (rawTab === 'pavia-plant') {
    return validDate ? `/pavia-plant?d=${validDate}` : '/pavia-plant';
  }
  if ((rawTab === 'kpis' || rawTab === 'water-loss') && canVerifyActivity) {
    const params = new URLSearchParams({ tab: rawTab });
    if (validDate) params.set('d', validDate);
    return `/analytics?${params.toString()}`;
  }
  return null;
}

export function resolveActivitiesTab(rawTab: string | null | undefined): ActivitiesTabId {
  const valid: readonly ActivitiesTabId[] = ['monitor', 'routes', 'job-orders', 'handovers'];
  if (rawTab && (valid as readonly string[]).includes(rawTab)) {
    return rawTab as ActivitiesTabId;
  }
  return 'monitor';
}

export function resolveAnalyticsTab(rawTab: string | null | undefined): AnalyticsTabId {
  return rawTab === 'water-loss' ? 'water-loss' : 'kpis';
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
