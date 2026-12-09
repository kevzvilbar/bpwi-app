'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { formatShortDayDate } from '@/lib/date';
import {
  groupSiteDirectory,
  siteHref,
  type SiteDirectoryEntry,
} from '@/lib/site-detail';
import { needsRestock } from '@/lib/inventory';
import { summarizeSiteStatus } from '@/lib/site-status';
import { formatSiteTypeBadge } from '@/lib/site-topology';
import { Badge, EmptyState, PageHeader, SegmentedTabs, Toolbar } from '@/components/ui';

export interface SiteDirectoryViewProps {
  entries: SiteDirectoryEntry[];
  today: string;
  /** When embedded inside SitesWorkspace, omit the outer container and PageHeader. */
  embedded?: boolean;
}

type SiteFilterMode = 'all' | 'facilities' | 'zones' | 'restock' | 'discrepancy' | 'pm';

function compactChildChipLabel(child: SiteDirectoryEntry, parentName: string): string {
  const escaped = parentName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stripped = child.siteName.replace(new RegExp(`^${escaped}\\s*[-–]?\\s*`, 'i'), '').trim();
  return stripped || child.siteName;
}

function pluralizeUnitPrefix(prefix: string): string {
  if (/s$/i.test(prefix)) return prefix;
  return `${prefix}s`;
}

function summarizeDirectoryChildChips(
  children: readonly SiteDirectoryEntry[],
  parentName: string,
): Array<{ key: string; label: string; title: string; isActive: boolean }> {
  const raw = children.map((ch) => ({
    key: ch.siteKey,
    label: compactChildChipLabel(ch, parentName),
    title: `${ch.siteName}${!ch.isActive ? ' (Inactive)' : ''}`,
    isActive: ch.isActive,
  }));
  if (raw.length <= 5) return raw;

  const out: Array<{ key: string; label: string; title: string; isActive: boolean }> = [];
  let i = 0;
  while (i < raw.length) {
    const cur = raw[i];
    const match = cur.label.match(/^(.+?)\s+(\d+)$/);
    if (cur.isActive && match) {
      const prefix = match[1];
      const startNum = Number(match[2]);
      let endNum = startNum;
      let j = i + 1;
      const titles = [cur.title];
      while (j < raw.length) {
        const next = raw[j];
        const nextMatch = next.isActive ? next.label.match(/^(.+?)\s+(\d+)$/) : null;
        if (nextMatch && nextMatch[1].toLowerCase() === prefix.toLowerCase() && Number(nextMatch[2]) === endNum + 1) {
          endNum += 1;
          titles.push(next.title);
          j += 1;
        } else {
          break;
        }
      }
      if (j - i >= 2) {
        out.push({
          key: `${cur.key}-${endNum}`,
          label: `${pluralizeUnitPrefix(prefix)} ${startNum}–${endNum}`,
          title: titles.join(', '),
          isActive: true,
        });
        i = j;
        continue;
      }
    }
    out.push(cur);
    i += 1;
  }
  return out;
}

/** Same meaning as the Inventory page: at least one low or out item. Discrepancies are filtered separately. */
function needsRestockEntry(e: SiteDirectoryEntry): boolean {
  return needsRestock(e.lowStockCount, e.outStockCount);
}

function matchesSearchEntry(e: SiteDirectoryEntry, q: string): boolean {
  if (e.siteName.toLowerCase().includes(q)) return true;
  if ((e.serviceAreaCode ?? '').toLowerCase().includes(q)) return true;
  if ((e.notes ?? '').toLowerCase().includes(q)) return true;
  return (e.children ?? []).some(
    (c) => c.siteName.toLowerCase().includes(q) || (c.notes ?? '').toLowerCase().includes(q),
  );
}

function SiteFacilityCard({ entry }: { entry: SiteDirectoryEntry }) {
  const status = summarizeSiteStatus({
    discrepancy: entry.discrepancyCount,
    out: entry.outStockCount,
    low: entry.lowStockCount,
    overduePm: entry.overduePmCount,
    openPm: entry.openPmCount,
  });
  const typeBadge = formatSiteTypeBadge({
    name: entry.siteName,
    area_code: entry.serviceAreaCode,
    site_type: entry.siteType,
    tank_type: entry.tankType,
    is_active: entry.isActive,
    stationCode: entry.stationCode ?? undefined,
  });

  return (
    <Link
      href={siteHref(entry.siteName)}
      className={`card site-card${!entry.isActive ? ' is-inactive' : ''}`}
    >
      <div className="row-between-wrap" style={{ gap: 6 }}>
        <strong style={{ fontSize: 14.5, color: 'var(--text)' }}>{entry.siteName}</strong>
        <div className="row-xs" style={{ gap: 4 }}>
          {!entry.isActive && <Badge size="sm" tone="neutral">Inactive</Badge>}
          <Badge size="sm" tone={entry.siteType === 'plant' ? 'info' : 'neutral'}>{typeBadge}</Badge>
          {entry.serviceAreaCode && <Badge size="sm" tone="neutral">{entry.serviceAreaCode}</Badge>}
        </div>
      </div>

      {entry.notes && (
        <div className="text-secondary-xs" style={{ lineHeight: 1.35 }}>
          {entry.notes}
        </div>
      )}

      {entry.children && entry.children.length > 0 && (
        <div className="site-child-chips" aria-label={`Assets under ${entry.siteName}`}>
          {summarizeDirectoryChildChips(entry.children, entry.siteName).map((ch) => (
            <span
              key={ch.key}
              className={`site-child-pill${!ch.isActive ? ' is-inactive' : ''}`}
              title={ch.title}
            >
              {ch.label}
              {!ch.isActive ? ' · inactive' : ''}
            </span>
          ))}
        </div>
      )}

      {status.worst && (
        <div className="row-wrap" style={{ gap: 6 }}>
          <Badge size="sm" tone={status.worst.tone}>{status.worst.label}</Badge>
        </div>
      )}

      <div className="row-between text-secondary-xs tabular-nums" style={{ marginTop: 'auto', paddingTop: 4 }}>
        <span>
          {status.details.length > 0 ? `${status.details.join(' · ')} · ` : ''}
          {entry.activityCount} log{entry.activityCount === 1 ? '' : 's'} · {entry.stockCount} stock
          {entry.photoCount > 0 ? ` · ${entry.photoCount} photo${entry.photoCount === 1 ? '' : 's'}` : ''}
        </span>
        <span>{entry.lastActivityDate ? formatShortDayDate(entry.lastActivityDate) : 'No recent logs'}</span>
      </div>
    </Link>
  );
}

export default function SiteDirectoryView({ entries, today, embedded = false }: SiteDirectoryViewProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<SiteFilterMode>('all');
  const [showInactive, setShowInactive] = useState(true);

  const inactiveCount = useMemo(
    () => entries.filter((e) => !e.isActive).length,
    [entries],
  );

  const facilitiesCount = entries.filter((e) => e.siteType !== 'zone').length;
  const zonesCount = entries.filter((e) => e.siteType === 'zone').length;
  // "Facilities" is identical to "All" whenever there are no zones, so the tab is hidden then.
  const hideFacilitiesTab = facilitiesCount === entries.length;
  const restockSites = entries.filter(needsRestockEntry).length;
  const discrepancySites = entries.filter((e) => e.discrepancyCount > 0).length;
  // A hidden tab must not keep filtering the list.
  const effectiveMode: SiteFilterMode =
    (filterMode === 'facilities' && hideFacilitiesTab) || (filterMode === 'discrepancy' && discrepancySites === 0)
      ? 'all'
      : filterMode;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (!showInactive && !e.isActive) return false;
      if (effectiveMode === 'facilities' && e.siteType === 'zone') return false;
      if (effectiveMode === 'zones' && e.siteType !== 'zone') return false;
      if (effectiveMode === 'restock' && !needsRestockEntry(e)) return false;
      if (effectiveMode === 'discrepancy' && e.discrepancyCount === 0) return false;
      if (effectiveMode === 'pm' && e.openPmCount === 0) return false;
      if (q && !matchesSearchEntry(e, q)) return false;
      return true;
    });
  }, [entries, search, effectiveMode, showInactive]);

  const grouped = useMemo(() => groupSiteDirectory(filtered), [filtered]);
  const openPmSites = entries.filter((e) => e.openPmCount > 0).length;

  return (
    <div
      className={embedded ? 'w-full stack-md' : 'card-pad w-full stack-md'}
      style={embedded ? undefined : { maxWidth: 1280, margin: '0 auto' }}
    >
      {!embedded && (
        <PageHeader
          title="Sites &amp; Wells Directory"
          subtitle={`Treatment plants, interconnected & standalone networks, facilities & zones (${formatShortDayDate(today)})`}
          actions={
            <Link href="/activities" className="btn btn-sm">
              Operations Monitor
            </Link>
          }
        />
      )}

      <Toolbar>
        <div className="mobile-scroll-tabs" style={{ maxWidth: '100%' }}>
        <SegmentedTabs
          ariaLabel="Filter sites"
          size="sm"
          value={effectiveMode}
          onChange={setFilterMode}
          items={[
            { id: 'all', label: `All (${entries.length})` },
            ...(hideFacilitiesTab ? [] : [{ id: 'facilities' as const, label: `Facilities (${facilitiesCount})` }]),
            { id: 'zones', label: `Zones (${zonesCount})` },
            { id: 'restock', label: `Needs Restock (${restockSites})` },
            ...(discrepancySites > 0 ? [{ id: 'discrepancy' as const, label: `Discrepancies (${discrepancySites})` }] : []),
            { id: 'pm', label: `Open PMs (${openPmSites})` },
          ]}
        />
        </div>
        {inactiveCount > 0 && (
          <button
            type="button"
            className={`filter-chip${showInactive ? ' is-active' : ''}`}
            aria-pressed={showInactive}
            onClick={() => setShowInactive((v) => !v)}
          >
            {showInactive ? `Showing Inactive (${inactiveCount})` : `Show Inactive (${inactiveCount})`}
          </button>
        )}
        <input
          type="search"
          className="input"
          aria-label="Search site or well"
          placeholder="Search plant, well, pumphouse, zone…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ flex: '1 1 200px', maxWidth: 320, minWidth: 0, marginLeft: 'auto' }}
        />
      </Toolbar>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching wells or sites"
          description="Try clearing the search query or switching back to All."
          action={
            search || filterMode !== 'all' || !showInactive ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSearch('');
                  setFilterMode('all');
                  setShowInactive(true);
                }}
              >
                Reset Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="stack-md">
          {grouped.plants.length > 0 && (
            <section className="site-dir-section" aria-label="Treatment Plants">
              <div className="site-dir-head">
                <strong style={{ fontSize: 15 }}>Treatment Plants</strong>
                <span className="text-secondary-xs">Independent plant facilities (not a subdivision service area)</span>
              </div>
              <div className="site-grid">
                {grouped.plants.map((plant) => (
                  <SiteFacilityCard key={plant.siteKey} entry={plant} />
                ))}
              </div>
            </section>
          )}

          {grouped.networks.map((net) => (
            <section key={net.id} className="site-dir-section" aria-label={net.label}>
              <div className="site-dir-head">
                <strong style={{ fontSize: 15 }}>{net.label}</strong>
                <span className="text-secondary-xs">{net.subtitle}</span>
              </div>

              <div className="stack-md">
                {net.areas.map((area) => (
                  <div key={area.code} className="card card-pad site-area-card stack-sm">
                    <div className="row-between-wrap" style={{ gap: 8 }}>
                      <div className="row-xs" style={{ gap: 8 }}>
                        <Badge size="sm" tone="info">{area.code}</Badge>
                        <strong style={{ fontSize: 14.5 }}>{area.name}</strong>
                      </div>
                      <span className="text-secondary-xs tabular-nums">
                        {area.facilities.length} facilit{area.facilities.length === 1 ? 'y' : 'ies'}
                        {area.zones.length > 0 ? ` · ${area.zones.length} ${area.subUnitLabel.toLowerCase()}s` : ''}
                      </span>
                    </div>

                    {area.facilities.length > 0 && (
                      <div className="stack-xs">
                        <span className="site-subhead">Supply Facilities (Wells · Pumphouses · Tanks)</span>
                        <div className="site-grid">
                          {area.facilities.map((fac) => (
                            <SiteFacilityCard key={fac.siteKey} entry={fac} />
                          ))}
                        </div>
                      </div>
                    )}

                    {area.zones.length > 0 && (
                      <div className="stack-xs">
                        <span className="site-subhead">Distribution Zones ({area.subUnitLabel}s)</span>
                        <div className="site-zone-strip">
                          {area.zones.map((z) => (
                            <Link key={z.siteKey} href={siteHref(z.siteName)} className="site-zone-pill">
                              <span style={{ fontWeight: 700 }}>{z.siteName}</span>
                              <span className="text-secondary-xs tabular-nums">
                                {z.activityCount} log{z.activityCount === 1 ? '' : 's'}
                                {z.openPmCount > 0 ? ` · ${z.openPmCount} PM` : ''}
                              </span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}

          {grouped.unassigned.length > 0 && (
            <section className="site-dir-section" aria-label="Other Saved Sites">
              <div className="site-dir-head">
                <strong style={{ fontSize: 15 }}>Other / Custom Locations</strong>
                <span className="text-secondary-xs">Saved or historical locations not assigned to a service area</span>
              </div>
              <div className="site-grid">
                {grouped.unassigned.map((u) => (
                  <SiteFacilityCard key={u.siteKey} entry={u} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
