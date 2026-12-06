'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { formatShortDayDate } from '@/lib/date';
import { siteHref, type SiteDirectoryEntry } from '@/lib/site-detail';
import { Badge, EmptyState, PageHeader, SegmentedTabs, Toolbar } from '@/components/ui';

export interface SiteDirectoryViewProps {
  entries: SiteDirectoryEntry[];
  today: string;
}

type SiteFilterMode = 'all' | 'alerts' | 'pm';

export default function SiteDirectoryView({ entries, today }: SiteDirectoryViewProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<SiteFilterMode>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (filterMode === 'alerts' && e.lowStockCount + e.outStockCount + e.discrepancyCount === 0) {
        return false;
      }
      if (filterMode === 'pm' && e.openPmCount === 0) {
        return false;
      }
      if (q && !e.siteName.toLowerCase().includes(q) && !(e.stationCode ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [entries, search, filterMode]);

  const alertSites = entries.filter((e) => e.lowStockCount + e.outStockCount + e.discrepancyCount > 0).length;
  const openPmSites = entries.filter((e) => e.openPmCount > 0).length;

  return (
    <div className="card-pad w-full stack-md" style={{ maxWidth: 1280, margin: '0 auto' }}>
      <PageHeader
        title="Sites &amp; Wells Directory"
        subtitle={`Unified view of activity logs, chemical stock, PM maintenance & photos (${formatShortDayDate(today)})`}
        actions={
          <Link href="/activities" className="btn btn-sm">
            Operations Monitor
          </Link>
        }
      />

      <Toolbar>
        <SegmentedTabs
          ariaLabel="Filter sites"
          size="sm"
          value={filterMode}
          onChange={setFilterMode}
          items={[
            { id: 'all', label: `All Sites (${entries.length})` },
            { id: 'alerts', label: `Stock Alerts (${alertSites})` },
            { id: 'pm', label: `Open PMs (${openPmSites})` },
          ]}
        />
        <input
          type="search"
          className="input"
          aria-label="Search site or well"
          placeholder="Search well, tank, or pump site…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ flex: '1 1 200px', maxWidth: 320, minWidth: 0, marginLeft: 'auto' }}
        />
      </Toolbar>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching wells or sites"
          description="Try clearing the search query or switching back to All Sites."
          action={
            search || filterMode !== 'all' ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSearch('');
                  setFilterMode('all');
                }}
              >
                Reset Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="site-grid">
          {filtered.map((s) => (
            <Link key={s.siteKey} href={siteHref(s.siteName)} className="card site-card">
              <div className="row-between-wrap" style={{ gap: 6 }}>
                <strong style={{ fontSize: 14.5, color: 'var(--text)' }}>{s.siteName}</strong>
                {s.stationCode && <Badge size="sm" tone="neutral">{s.stationCode}</Badge>}
              </div>

              <div className="row-wrap" style={{ gap: 6 }}>
                {s.discrepancyCount > 0 && <Badge size="sm" tone="danger">{s.discrepancyCount} discrepancy</Badge>}
                {s.outStockCount > 0 && <Badge size="sm" tone="danger">{s.outStockCount} out</Badge>}
                {s.lowStockCount > 0 && <Badge size="sm" tone="warn">{s.lowStockCount} low stock</Badge>}
                {s.overduePmCount > 0 && <Badge size="sm" tone="danger">{s.overduePmCount} PM overdue</Badge>}
                {s.openPmCount > 0 && s.overduePmCount === 0 && (
                  <Badge size="sm" tone="info">{s.openPmCount} PM open</Badge>
                )}
              </div>

              <div className="row-between text-secondary-xs tabular-nums" style={{ marginTop: 'auto', paddingTop: 4 }}>
                <span>
                  {s.activityCount} log{s.activityCount === 1 ? '' : 's'} · {s.stockCount} stock
                  {s.photoCount > 0 ? ` · ${s.photoCount} photo${s.photoCount === 1 ? '' : 's'}` : ''}
                </span>
                <span>{s.lastActivityDate ? formatShortDayDate(s.lastActivityDate) : 'No recent logs'}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
