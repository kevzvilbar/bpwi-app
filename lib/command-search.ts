/**
 * Pure global command-palette indexing, grouping, and ranking helpers (Ctrl+K).
 * Intentionally free of `@/` imports so Node's native test runner executes it directly.
 */

export type CommandCategory = 'sites' | 'operators' | 'job_orders' | 'actions';

export interface CommandItem {
  id: string;
  category: CommandCategory;
  title: string;
  subtitle?: string;
  href: string;
  badge?: string;
  keywords?: string[];
}

export interface CommandGroup {
  category: CommandCategory;
  label: string;
  items: CommandItem[];
}

const GROUP_ORDER: readonly { category: CommandCategory; label: string }[] = [
  { category: 'sites', label: 'Wells & Sites' },
  { category: 'job_orders', label: 'Job Orders' },
  { category: 'operators', label: 'Operators' },
  { category: 'actions', label: 'Quick Actions & Views' },
];

export function buildQuickActionCommands(ctx: {
  role: string;
  isAdmin: boolean;
  canEdit?: boolean;
  canApprove: boolean;
  canGenerate: boolean;
  canVerifyActivity: boolean;
}): CommandItem[] {
  const isField = ctx.role === 'operator';
  const canManageAssets = Boolean(ctx.canEdit);
  const items: CommandItem[] = [
    ...(isField
      ? [{ id: 'act-field', category: 'actions' as const, title: "Today's Tasks & Shift", subtitle: 'Field workspace home', href: '/field', keywords: ['mobile', 'today', 'tasks'] }]
      : [{ id: 'act-roster', category: 'actions' as const, title: 'Monthly Roster & Schedule', subtitle: 'Shift assignments & coverage', href: '/', keywords: ['schedule', 'shifts', 'home'] }]),
    {
      id: 'act-monitor',
      category: 'actions',
      title: isField ? 'My Activities' : 'Operations Monitor',
      subtitle: 'Live duty feed & activity verification',
      href: '/activities',
      keywords: ['feed', 'logs', 'verify'],
    },
    {
      id: 'act-sites',
      category: 'actions',
      title: 'Sites & Wells Directory',
      subtitle: 'Per-well activity, stock, PM & photos',
      href: '/sites',
      keywords: ['wells', 'stations', 'pumps', 'site'],
    },
    {
      id: 'act-pavia',
      category: 'actions',
      title: 'Pavia Plant Ops',
      subtitle: 'Daily meter readings, balance & plant logs',
      href: '/pavia-plant',
      keywords: ['meters', 'water balance', 'chlorine', 'pac'],
    },
    {
      id: 'act-nwrb',
      category: 'actions',
      title: 'NWRB Quarterly Extraction',
      subtitle: 'Wells & plant NWRB-MED-21-Ro reports & permits',
      href: '/nwrb',
      keywords: ['nwrb', 'extraction', 'permit', 'quarterly', 'med-21', 'withdrawal'],
    },
    {
      id: 'act-pm',
      category: 'actions',
      title: 'PM Plan Calendar',
      subtitle: 'Preventive maintenance schedule',
      href: '/pm',
      keywords: ['maintenance', 'calendar', 'tasks'],
    },
    {
      id: 'act-inventory',
      category: 'actions',
      title: 'Consumables Inventory',
      subtitle: 'Per-site chlorine, chemical & fuel stock',
      href: '/inventory',
      keywords: ['stock', 'chlorine', 'diesel', 'ledger'],
    },
    {
      id: 'act-standby',
      category: 'actions',
      title: 'Standby Call Sheet',
      subtitle: 'On-call & standby operator roster',
      href: '/call-sheet',
      keywords: ['on-call', 'oc', 'dwp', 'erp'],
    },
    {
      id: 'act-jo',
      category: 'actions',
      title: 'Job Orders',
      subtitle: 'Open & completed maintenance work orders',
      href: '/activities?tab=job-orders',
      keywords: ['work order', 'dispatch'],
    },
    {
      id: 'act-handovers',
      category: 'actions',
      title: 'Shift Handovers',
      subtitle: 'Shift turnover notes & pending items',
      href: '/activities?tab=handovers',
      keywords: ['turnover', 'shift'],
    },
    {
      id: 'act-reports',
      category: 'actions',
      title: isField ? 'My Accomplishment Report' : 'Accomplishment Reports',
      subtitle: 'BPEMS-F-002 daily reports & bulk PDF',
      href: '/reports',
      keywords: ['pdf', 'bpems', 'print'],
    },
    {
      id: 'act-incidents',
      category: 'actions',
      title: 'Incident Reports',
      subtitle: 'BPHRD-F-0043 incident filing, review & printable form',
      href: '/incidents',
      keywords: ['incident', 'bphrd', 'f-0043', 'safety', 'report', 'print'],
    },
  ];

  if (ctx.canVerifyActivity) {
    items.push(
      {
        id: 'act-kpis',
        category: 'actions',
        title: 'KPIs & Fuel Analytics',
        subtitle: 'Operator scorecard & fuel consumption',
        href: '/analytics?tab=kpis',
        keywords: ['analytics', 'fuel', 'scorecard'],
      },
      {
        id: 'act-water-loss',
        category: 'actions',
        title: 'Water Loss Tabulation',
        subtitle: 'Backwash & flushing loss summary',
        href: '/analytics?tab=water-loss',
        keywords: ['analytics', 'backwash', 'flushing', 'nrw'],
      },
    );
  }

  if (ctx.canGenerate) {
    items.push({
      id: 'act-generate',
      category: 'actions',
      title: 'Generate Schedule',
      subtitle: 'Monthly roster template generator',
      href: '/generate',
      keywords: ['template', 'rotation'],
    });
  }

  if (ctx.canApprove || ctx.role === 'manager') {
    items.push({
      id: 'act-requests',
      category: 'actions',
      title: 'Change Requests',
      subtitle: 'Schedule & leave approval queue',
      href: '/requests',
      keywords: ['approvals', 'leave'],
    });
  }

  if (canManageAssets) {
    items.push(
      {
        id: 'act-sites-locations',
        category: 'actions',
        title: 'Manage Sites & Locations',
        subtitle: 'Canonical site topology, hierarchy, genset capacity & merges',
        href: '/sites?tab=locations',
        keywords: ['sites', 'locations', 'wells', 'topology', 'merge', 'pm locations'],
      },
      {
        id: 'act-sites-gensets',
        category: 'actions',
        title: 'Manage Gensets & Assignments',
        subtitle: 'Genset registry, site relocation, swaps & transfer history',
        href: '/sites?tab=gensets',
        keywords: ['gensets', 'generators', 'assignments', 'swap', 'transfer'],
      },
    );
  }

  if (ctx.isAdmin || ctx.role === 'manager' || ctx.role === 'scheduler') {
    items.push({
      id: 'act-org',
      category: 'actions',
      title: 'Org Chart',
      subtitle: 'Reporting structure & plant seats',
      href: '/org-chart',
      keywords: ['team', 'hierarchy'],
    });
  }

  if (ctx.isAdmin) {
    items.push({
      id: 'act-setup',
      category: 'actions',
      title: 'Operators, Users & Setup',
      subtitle: 'Roster staff, shift codes, access & audit log',
      href: '/operators',
      keywords: ['admin', 'users', 'settings', 'audit'],
    });
  }

  return items;
}

export function buildSearchCommandItems(index: {
  operators: readonly { id: string; full_name: string; position: string | null; default_station: string | null }[];
  sites: readonly { name: string; stationCode?: string | null }[];
  jobOrders: readonly {
    id: string;
    jo_number: string;
    title: string;
    site_or_well: string | null;
    status: string;
    priority: string;
  }[];
}): CommandItem[] {
  const siteItems: CommandItem[] = index.sites.map((s) => ({
    id: `site-${s.name.toLowerCase()}`,
    category: 'sites',
    title: s.name,
    subtitle: s.stationCode ? `Station ${s.stationCode} · Activity, stock & PM` : 'Site · Activity, stock & PM',
    href: `/sites/${encodeURIComponent(s.name.trim())}`,
    badge: s.stationCode ?? undefined,
    keywords: [s.name, s.stationCode ?? '', 'well', 'site'].filter(Boolean),
  }));

  const joItems: CommandItem[] = index.jobOrders.map((j) => ({
    id: `jo-${j.id}`,
    category: 'job_orders',
    title: `${j.jo_number} · ${j.title}`,
    subtitle: j.site_or_well ? `${j.site_or_well} · ${j.status.replace(/_/g, ' ')}` : j.status.replace(/_/g, ' '),
    href: '/activities?tab=job-orders',
    badge: j.priority === 'high' ? 'High' : j.status === 'in_progress' ? 'Active' : j.status === 'submitted' ? 'For Verification' : j.status,
    keywords: [j.jo_number, j.title, j.site_or_well ?? '', j.status].filter(Boolean),
  }));

  const opItems: CommandItem[] = index.operators.map((o) => ({
    id: `op-${o.id}`,
    category: 'operators',
    title: o.full_name,
    subtitle: [o.position, o.default_station].filter(Boolean).join(' · ') || 'Operator',
    href: `/activities?op=${encodeURIComponent(o.id)}`,
    badge: o.default_station ?? undefined,
    keywords: [o.full_name, o.position ?? '', o.default_station ?? ''].filter(Boolean),
  }));

  return [...siteItems, ...joItems, ...opItems];
}

function scoreCommandMatch(item: CommandItem, tokens: readonly string[]): number {
  if (tokens.length === 0) return 1;
  const titleLower = item.title.toLowerCase();
  const subLower = (item.subtitle ?? '').toLowerCase();
  const kwLower = (item.keywords ?? []).join(' ').toLowerCase();
  const haystack = `${titleLower} ${subLower} ${kwLower}`;

  for (const tok of tokens) {
    if (!haystack.includes(tok)) return 0;
  }

  let score = 10;
  const fullQuery = tokens.join(' ');
  if (titleLower.startsWith(fullQuery)) score += 30;
  else if (titleLower.includes(fullQuery)) score += 15;
  if (tokens.every((t) => titleLower.includes(t))) score += 8;
  return score;
}

export function filterAndRankCommands(
  items: readonly CommandItem[],
  query: string,
  maxPerGroup = 6,
): CommandGroup[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const byCat = new Map<CommandCategory, Array<{ item: CommandItem; score: number }>>();
  for (const item of items) {
    const score = scoreCommandMatch(item, tokens);
    if (score <= 0) continue;
    const list = byCat.get(item.category) ?? [];
    list.push({ item, score });
    byCat.set(item.category, list);
  }

  const out: CommandGroup[] = [];
  for (const g of GROUP_ORDER) {
    const matches = byCat.get(g.category);
    if (!matches || matches.length === 0) continue;
    matches.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
    out.push({
      category: g.category,
      label: g.label,
      items: matches.slice(0, maxPerGroup).map((m) => m.item),
    });
  }
  return out;
}
