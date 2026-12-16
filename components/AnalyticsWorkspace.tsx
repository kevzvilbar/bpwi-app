'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { addIsoDays as addDays } from '@/lib/date';
import { NAV_TAB_SYNC_EVENT, resolveAnalyticsTab, type AnalyticsTabId } from '@/lib/navigation';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';
import type { ComplianceUserLinkInput } from '@/lib/accomplishment-compliance';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { KpiArea, KpiOp, KpiShift } from '@/components/kpi/useActivitiesKpiData';
import { DatePickerButton, PageHeader, SegmentedTabs } from '@/components/ui';

const ActivitiesKpiTab = dynamic(() => import('@/components/ActivitiesKpiTab'), { ssr: false });
const ActivitiesWaterLossTab = dynamic(() => import('@/components/ActivitiesWaterLossTab'), { ssr: false });
const AreaReportModal = dynamic(() => import('@/components/reports/AreaReportModal'), { ssr: false });

export interface AnalyticsWorkspaceProps {
  anchorDate: string;
  today: string;
  initialTab: AnalyticsTabId;
  orgId?: string;
  orgName: string;
  role?: string;
  userName?: string;
  operators: KpiOp[];
  profiles: ActivityProfileLookup[];
  userLinks?: ComplianceUserLinkInput[];
  nowManilaMinutes?: number;
  areas: Array<KpiArea & { sub_sites?: string[] }>;
  shifts: KpiShift[];
  pmLocations: PmLocationRow[];
}

export default function AnalyticsWorkspace({
  anchorDate,
  today,
  initialTab,
  orgId,
  orgName,
  role,
  userName = '',
  operators,
  profiles,
  userLinks,
  nowManilaMinutes,
  areas,
  shifts,
  pmLocations,
}: AnalyticsWorkspaceProps) {
  const router = useRouter();
  const [tab, setTab] = useState<AnalyticsTabId>(initialTab);
  const [areaReportOpen, setAreaReportOpen] = useState(false);
  const canGenerateAreaReport = Boolean(orgId) && (role === 'admin' || role === 'manager');

  useEffect(() => {
    setTab(resolveAnalyticsTab(initialTab));
  }, [initialTab]);

  function handleTabChange(nextTab: AnalyticsTabId) {
    setTab(nextTab);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.set('tab', nextTab);
      const qs = params.toString();
      window.history.replaceState(window.history.state, '', `${window.location.pathname}?${qs}`);
      window.dispatchEvent(new Event(NAV_TAB_SYNC_EVENT));
    }
  }

  function navigateDate(nextDate: string) {
    const params = new URLSearchParams({ tab, d: nextDate });
    router.push(`/analytics?${params.toString()}`);
  }

  return (
    <div className="stack-md activities-monitor-shell">
      <div className="stack-xs mobile-toolbar-compact activities-monitor-header">
        <PageHeader
          className="mb-0"
          title="Analytics"
          subtitle="Operator KPI scorecards, fuel usage, and non-revenue water loss tabulation"
          actions={
            <div className="activities-header-controls">
              <div className="row-xs">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => navigateDate(addDays(anchorDate, -1))}
                  aria-label="Previous day"
                >
                  ‹
                </button>
                <DatePickerButton
                  value={anchorDate}
                  today={today}
                  onChange={navigateDate}
                  ariaLabel="Analytics anchor date"
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => navigateDate(addDays(anchorDate, 1))}
                  aria-label="Next day"
                >
                  ›
                </button>
                {anchorDate !== today && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => navigateDate(today)}
                  >
                    Today
                  </button>
                )}
              </div>
              {canGenerateAreaReport && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setAreaReportOpen(true)}
                >
                  Area Report (PDF)
                </button>
              )}
              <Link href="/activities" className="btn btn-sm">
                Operations Monitor
              </Link>
            </div>
          }
        />
      </div>

      <div className="mobile-scroll-tabs">
        <SegmentedTabs
          ariaLabel="Analytics sections"
          value={tab}
          onChange={handleTabChange}
          items={[
            { id: 'kpis', label: 'KPIs & Fuel' },
            { id: 'water-loss', label: 'Water Loss' },
          ]}
        />
      </div>

      {tab === 'kpis' && (
        <ActivitiesKpiTab
          anchorDate={anchorDate}
          today={today}
          nowManilaMinutes={nowManilaMinutes}
          operators={operators}
          userLinks={userLinks}
          areas={areas}
          shifts={shifts}
        />
      )}

      {tab === 'water-loss' && (
        <ActivitiesWaterLossTab
          anchorDate={anchorDate}
          orgName={orgName}
          operators={operators}
          profiles={profiles}
          areas={areas}
          pmLocations={pmLocations}
        />
      )}
      {canGenerateAreaReport && areaReportOpen && orgId && (
        <AreaReportModal
          open={areaReportOpen}
          onClose={() => setAreaReportOpen(false)}
          orgId={orgId}
          orgName={orgName}
          userName={userName}
          today={today}
          initialAnchorDate={anchorDate}
        />
      )}
    </div>
  );
}
