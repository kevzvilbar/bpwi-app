import type { WorkspaceMode } from './navigation.ts';

export const DEFAULT_APP_TITLE = 'Plant Operations';

const ROUTE_TITLES: Array<{ prefix: string; title: string; mobileTitle?: string }> = [
  { prefix: '/field', title: 'Tasks', mobileTitle: 'Today' },
  { prefix: '/mobile', title: 'Tasks', mobileTitle: 'Today' },
  { prefix: '/activities', title: 'Operations Monitor', mobileTitle: 'Monitor' },
  { prefix: '/pavia-plant', title: 'Pavia Plant', mobileTitle: 'Pavia Plant' },
  { prefix: '/sites', title: 'Sites & Wells', mobileTitle: 'Sites' },
  { prefix: '/pm', title: 'PM Plan', mobileTitle: 'PM Plan' },
  { prefix: '/call-sheet', title: 'Standby', mobileTitle: 'Standby' },
  { prefix: '/inventory', title: 'Inventory', mobileTitle: 'Inventory' },
  { prefix: '/nwrb', title: 'NWRB Extraction', mobileTitle: 'NWRB' },
  { prefix: '/analytics', title: 'Analytics', mobileTitle: 'Analytics' },
  { prefix: '/reports', title: 'Reports', mobileTitle: 'Reports' },
  { prefix: '/incidents', title: 'Incident Reports', mobileTitle: 'Incidents' },
  { prefix: '/requests', title: 'Change Requests', mobileTitle: 'Requests' },
  { prefix: '/operators', title: 'Operators & Setup', mobileTitle: 'Setup' },
  { prefix: '/org-chart', title: 'Org Chart', mobileTitle: 'Org Chart' },
  { prefix: '/generate', title: 'Generate Schedule', mobileTitle: 'Generate' },
  { prefix: '/leave', title: 'Leave Summary', mobileTitle: 'Leave' },
  { prefix: '/login', title: 'Sign in', mobileTitle: 'Sign in' },
];

/** Field staff see the same page as "My Activities" (everyone else sees "Operations Monitor"). */
const FIELD_ROUTE_TITLES: Record<string, { title: string; mobileTitle: string }> = {
  '/activities': { title: 'My Activities', mobileTitle: 'My Activities' },
};

function findRouteTitle(pathname: string, mode?: WorkspaceMode) {
  const match = ROUTE_TITLES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  if (match && mode === 'field' && FIELD_ROUTE_TITLES[match.prefix]) {
    return { ...match, ...FIELD_ROUTE_TITLES[match.prefix] };
  }
  return match;
}

export function normalizeAppTitleDisplay(appTitle: string | null | undefined): string {
  const trimmed = (appTitle ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'operations & plant schedule') {
    return DEFAULT_APP_TITLE;
  }
  return trimmed;
}

export function getRoutePageLabel(pathname: string, mode?: WorkspaceMode): string {
  const match = findRouteTitle(pathname, mode);
  return match ? match.title : 'Monthly Schedule';
}

export function getMobileHeaderLabel(pathname: string, mode?: WorkspaceMode): string {
  const match = findRouteTitle(pathname, mode);
  return match ? (match.mobileTitle ?? match.title) : 'Schedule';
}

export function getDocumentTitle(pathname: string, orgName: string, appTitle: string, mode?: WorkspaceMode): string {
  const cleanOrg = orgName.trim() || 'BP Waterworks, Inc.';
  const cleanApp = normalizeAppTitleDisplay(appTitle);
  const match = findRouteTitle(pathname, mode);
  return match ? `${match.title} · ${cleanOrg}` : `${cleanOrg} · ${cleanApp}`;
}
