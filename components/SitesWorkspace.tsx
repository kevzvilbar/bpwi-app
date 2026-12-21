'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { formatShortDayDate } from '@/lib/date';
import type { SiteDirectoryEntry } from '@/lib/site-detail';
import {
  buildSavedLocationCatalog,
  type PmAreaWithSubSites,
  type PmLocationRow,
} from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';
import { buildSitesTabHref, resolveSitesTab, type SitesTabId } from '@/lib/sites-tabs';
import { PageHeader, SegmentedTabs } from '@/components/ui';
import SiteDirectoryView from '@/components/SiteDirectoryView';
import SiteLocationsManager from '@/components/SiteLocationsManager';
import MeterRegistry from './MeterRegistry';
import GensetsManager from '@/components/GensetsManager';

export interface SitesWorkspaceProps {
  entries: SiteDirectoryEntry[];
  today: string;
  orgId: string;
  canManageMeters?: boolean;
  canManageAssets: boolean;
  canManageGensets: boolean;
  initialTab?: string | null;
  pmLocations: PmLocationRow[];
  pmLocationsTableReady: boolean;
  areas: PmAreaWithSubSites[];
  gensets: GensetRow[];
  gensetsTableReady: boolean;
}

export default function SitesWorkspace({
  entries,
  today,
  orgId,
  canManageMeters = false,
  canManageAssets,
  canManageGensets,
  initialTab,
  pmLocations: initialPmLocations,
  pmLocationsTableReady,
  areas,
  gensets: initialGensets,
  gensetsTableReady,
}: SitesWorkspaceProps) {
  const router = useRouter();
  const [requestedTab, setRequestedTab] = useState(initialTab);
  const activeTab = resolveSitesTab(requestedTab, canManageAssets, canManageGensets, canManageMeters);
  const [pmLocations, setPmLocations] = useState<PmLocationRow[]>(initialPmLocations);
  const [gensets, setGensets] = useState<GensetRow[]>(initialGensets);
  const locationsDirtyRef = useRef(false);

  // `initialTab` only seeds the first render. When the URL's ?tab= changes while this page is already open
  // (e.g. picking "Manage Gensets" in the command palette), follow it instead of keeping the old tab.
  const searchParams = useSearchParams();
  const urlTab = searchParams?.get('tab') ?? null;
  const lastUrlTabRef = useRef(urlTab);
  useEffect(() => {
    if (lastUrlTabRef.current === urlTab) return;
    lastUrlTabRef.current = urlTab;
    setRequestedTab(urlTab);
  }, [urlTab]);

  const savedLocations = useMemo(
    () => buildSavedLocationCatalog(pmLocations, areas),
    [pmLocations, areas],
  );

  const handleTabChange = (nextTab: SitesTabId) => {
    const resolved = resolveSitesTab(nextTab, canManageAssets, canManageGensets, canManageMeters);
    setRequestedTab(resolved);
    if (typeof window !== 'undefined') {
      const nextHref = buildSitesTabHref(resolved);
      if (`${window.location.pathname}${window.location.search}` !== nextHref) {
        window.history.replaceState(window.history.state, '', nextHref);
      }
    }
    if (resolved === 'directory' && locationsDirtyRef.current) {
      locationsDirtyRef.current = false;
      router.refresh();
    }
  };

  if (!canManageAssets && !canManageGensets && !canManageMeters) {
    return <SiteDirectoryView entries={entries} today={today} />;
  }

  return (
    <div className="card-pad w-full stack-md u-margin-0-auto-max-width-1280px">
      <PageHeader
        title="Sites &amp; Wells"
        subtitle={`Facility directory, canonical site topology & genset assignments (${formatShortDayDate(today)})`}
        actions={
          <Link href="/activities" className="btn btn-sm">
            Operations Monitor
          </Link>
        }
      />

      <div className="mobile-scroll-tabs u-max-width-100">
        <SegmentedTabs
          ariaLabel="Sites workspace sections"
          size="sm"
          value={activeTab}
          onChange={handleTabChange}
          items={[
            { id: 'directory', label: `Directory (${entries.length})` },
            ...(canManageAssets ? [{ id: 'locations' as const, label: `Sites & Locations (${pmLocations.length})` }] : []),
            ...(canManageMeters ? [{id:'meters' as const,label:'Meters'}] : []),
            ...(canManageGensets ? [{ id: 'gensets' as const, label: `Gensets & Assignments (${gensets.length})` }] : []),
          ]}
        />
      </div>

      {activeTab === 'directory' && (
        <SiteDirectoryView entries={entries} today={today} embedded />
      )}

      {activeTab === 'locations' && (
        <section aria-label="Manage Sites and Locations">
          <SiteLocationsManager
            orgId={orgId}
            canEdit={canManageAssets}
            tableReady={pmLocationsTableReady}
            pmLocations={pmLocations}
            setPmLocations={setPmLocations}
            areas={areas}
            onMutated={() => {
              locationsDirtyRef.current = true;
            }}
          />
        </section>
      )}

      {activeTab==='meters' && <MeterRegistry org={orgId} locations={pmLocations} today={today}/>}
      {activeTab === 'gensets' && (
        <section aria-label="Manage Gensets and Site Assignments">
          <GensetsManager
            orgId={orgId}
            canEdit={canManageGensets}
            tableReady={gensetsTableReady}
            gensets={gensets}
            setGensets={setGensets}
            savedLocations={savedLocations}
          />
        </section>
      )}
    </div>
  );
}
