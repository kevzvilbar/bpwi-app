export const DEFAULT_APP_TITLE = 'Plant Operations';

const ROUTE_TITLES: Array<{ prefix: string; title: string; mobileTitle?: string }> = [
  { prefix: '/field', title: 'Tasks', mobileTitle: 'Today' },
  { prefix: '/mobile', title: 'Tasks', mobileTitle: 'Today' },
  { prefix: '/activities', title: 'Activities', mobileTitle: 'Monitor' },
  { prefix: '/pavia-plant', title: 'Pavia Plant', mobileTitle: 'Pavia Plant' },
  { prefix: '/sites', title: 'Sites & Wells', mobileTitle: 'Sites' },
  { prefix: '/pm', title: 'PM Plan', mobileTitle: 'PM Plan' },
  { prefix: '/call-sheet', title: 'Standby', mobileTitle: 'Standby' },
  { prefix: '/inventory', title: 'Inventory', mobileTitle: 'Inventory' },
  { prefix: '/nwrb', title: 'NWRB Extraction', mobileTitle: 'NWRB' },
  { prefix: '/reports', title: 'Reports', mobileTitle: 'Reports' },
  { prefix: '/requests', title: 'Change Requests', mobileTitle: 'Requests' },
  { prefix: '/operators', title: 'Operators & Setup', mobileTitle: 'Setup' },
  { prefix: '/org-chart', title: 'Org Chart', mobileTitle: 'Org Chart' },
  { prefix: '/generate', title: 'Generate Schedule', mobileTitle: 'Generate' },
  { prefix: '/leave', title: 'Leave Summary', mobileTitle: 'Leave' },
  { prefix: '/login', title: 'Sign in', mobileTitle: 'Sign in' },
];

export function normalizeAppTitleDisplay(appTitle: string | null | undefined): string {
  const trimmed = (appTitle ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'operations & plant schedule') {
    return DEFAULT_APP_TITLE;
  }
  return trimmed;
}

export function getRoutePageLabel(pathname: string): string {
  const match = ROUTE_TITLES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  return match ? match.title : 'Monthly Schedule';
}

export function getMobileHeaderLabel(pathname: string): string {
  const match = ROUTE_TITLES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  return match ? (match.mobileTitle ?? match.title) : 'Schedule';
}

export function getDocumentTitle(pathname: string, orgName: string, appTitle: string): string {
  const cleanOrg = orgName.trim() || 'BP Waterworks, Inc.';
  const cleanApp = normalizeAppTitleDisplay(appTitle);
  const match = ROUTE_TITLES.find((r) => pathname === r.prefix || pathname.startsWith(`${r.prefix}/`));
  return match ? `${match.title} · ${cleanOrg}` : `${cleanOrg} · ${cleanApp}`;
}
