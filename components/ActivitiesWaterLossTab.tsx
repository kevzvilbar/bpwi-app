'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { supabaseBrowser } from '@/lib/supabase/client';
import { fetchWaterLossActivities } from '@/lib/activity-ops-api';
import { formatShortDateRange } from '@/lib/date';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';
import {
  buildSavedLocationCatalog,
  normalizeLocationKey,
  type PmLocationRow,
} from '@/lib/pm-locations';
import {
  buildWaterLossCsv,
  buildWaterLossTabulation,
  monthToDateRange,
  resolveWaterLossLocation,
  shiftMonth,
  type WaterLossRawRow,
  type WaterLossStatusFilter,
  type WaterLossTypeFilter,
} from '@/lib/water-loss-tabulation';
import { AlertBanner, Badge, DatePickerButton, SegmentedTabs, Sparkline, type BadgeTone } from '@/components/ui';
import { buildDailyWaterLossSeries } from '@/lib/sparklines';

const PrintableWaterLossReport = dynamic(() => import('@/components/PrintableWaterLossReport'), {
  ssr: false,
});

export interface ActivitiesWaterLossTabProps {
  anchorDate: string;
  orgName: string;
  operators: Array<{ id: string; full_name: string; position: string | null }>;
  profiles?: ActivityProfileLookup[];
  areas: Array<{ id: string; code: string; name: string | null; category: string; sub_sites?: string[] }>;
  pmLocations?: PmLocationRow[];
}

function statusTone(status: string): BadgeTone {
  if (status === 'verified') return 'ok';
  if (status === 'flagged') return 'danger';
  return 'info';
}

export default function ActivitiesWaterLossTab({
  anchorDate,
  orgName,
  operators,
  profiles = [],
  areas,
  pmLocations = [],
}: ActivitiesWaterLossTabProps) {
  const initialMonth = /^\d{4}-\d{2}/.test(anchorDate) ? anchorDate.slice(0, 7) : '2026-01';
  const initialRange = monthToDateRange(initialMonth);

  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [fromDate, setFromDate] = useState<string>(initialRange.from);
  const [toDate, setToDate] = useState<string>(initialRange.to);
  const [customRange, setCustomRange] = useState<boolean>(false);

  const [typeFilter, setTypeFilter] = useState<WaterLossTypeFilter>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<WaterLossStatusFilter>('all');

  const [rawRows, setRawRows] = useState<WaterLossRawRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errMsg, setErrMsg] = useState<string>('');
  const [printOpen, setPrintOpen] = useState<boolean>(false);

  useEffect(() => {
    if (customRange || !/^\d{4}-\d{2}/.test(anchorDate)) return;
    const nextMonth = anchorDate.slice(0, 7);
    if (nextMonth !== selectedMonth) {
      const nextRange = monthToDateRange(nextMonth);
      setSelectedMonth(nextMonth);
      setFromDate(nextRange.from);
      setToDate(nextRange.to);
    }
  }, [anchorDate, customRange, selectedMonth]);

  const applyMonth = (ym: string) => {
    if (!/^\d{4}-\d{2}$/.test(ym)) return;
    const range = monthToDateRange(ym);
    setCustomRange(false);
    setSelectedMonth(ym);
    setFromDate(range.from);
    setToDate(range.to);
  };

  useEffect(() => {
    if (!fromDate || !toDate) return;
    if (fromDate > toDate) {
      setErrMsg('"From" date cannot be after "To" date.');
      setRawRows([]);
      setLoading(false);
      return;
    }

    let active = true;
    const loadRows = async () => {
      setLoading(true);
      setErrMsg('');
      const res = await fetchWaterLossActivities(supabaseBrowser, fromDate, toDate);
      if (!active) return;
      if (res.error) {
        setErrMsg(res.error);
        setRawRows([]);
      } else {
        setRawRows(res.data);
      }
      setLoading(false);
    };

    void loadRows();
    return () => {
      active = false;
    };
  }, [fromDate, toDate]);

  const areaById = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);
  const opById = useMemo(() => new Map(operators.map((o) => [o.id, o])), [operators]);
  const profileById = useMemo(() => new Map(profiles.map((u) => [u.id, u])), [profiles]);

  const locationOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    const saved = buildSavedLocationCatalog(pmLocations, areas);
    for (const opt of saved) {
      const k = normalizeLocationKey(opt.name);
      if (k && !byKey.has(k)) byKey.set(k, opt.name);
    }
    for (const row of rawRows) {
      if (row.is_sample === true) continue;
      if (row.activity_type !== 'backwash' && row.activity_type !== 'flushing') continue;
      const loc = resolveWaterLossLocation(row);
      const k = normalizeLocationKey(loc);
      if (k && !byKey.has(k)) byKey.set(k, loc);
    }
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [pmLocations, areas, rawRows]);

  const tabulation = useMemo(
    () =>
      buildWaterLossTabulation(rawRows, {
        typeFilter,
        locationFilter,
        statusFilter,
        areaById,
        opById,
        profileById,
      }),
    [rawRows, typeFilter, locationFilter, statusFilter, areaById, opById, profileById],
  );

  const { totals } = tabulation;
  const dailyLossSeries = useMemo(
    () =>
      buildDailyWaterLossSeries(
        tabulation.entries.map((e) => ({ activity_date: e.activityDate, volumeM3: e.volumeM3 ?? 0 })),
      ),
    [tabulation.entries],
  );
  const totalVol = totals.totalVolumeM3;
  const backwashPct = totalVol > 0 ? Math.round((totals.backwashVolumeM3 / totalVol) * 1000) / 10 : 0;
  const flushingPct = totalVol > 0 ? Math.round((totals.flushingVolumeM3 / totalVol) * 1000) / 10 : 0;
  const hasFilters = typeFilter !== 'all' || locationFilter !== 'all' || statusFilter !== 'all';

  const handleExportCsv = () => {
    const csv = buildWaterLossCsv(tabulation, {
      fromDate,
      toDate,
      typeFilter,
      locationFilter,
      statusFilter,
    });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `bpwi-water-loss-${fromDate}_to_${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="stack-md">
      {/* Controls & Filter Toolbar */}
      <div className="card card-pad stack-sm">
        <div className="row-between-wrap u-gap-10px">
          <div>
            <strong className="u-font-size-15px">Water Loss Tabulation — Backwash &amp; Flushing</strong>
            <div className="text-secondary-xs">
              Real submitted field logs only (24h sample logs excluded). Separate or filter by location, Backwash, or Flushing.
            </div>
          </div>
          <div className="row-wrap u-gap-8px">
            <button
              type="button"
              className="btn btn-sm"
              disabled={loading}
              onClick={handleExportCsv}
            >
              Export CSV
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={loading}
              onClick={() => setPrintOpen(true)}
            >
              Print / Save PDF
            </button>
          </div>
        </div>

        <div className="row-wrap u-align-items-flex-end-gap-10px">
          <div className="row-wrap u-align-items-center-gap-4px">
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Previous month"
              onClick={() => applyMonth(shiftMonth(selectedMonth, -1))}
            >
              ‹
            </button>
            <input
              type="month"
              className="input wl-month-input"
              aria-label="Reporting month"
              value={selectedMonth}
              onChange={(e) => e.target.value && applyMonth(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Next month"
              onClick={() => applyMonth(shiftMonth(selectedMonth, 1))}
            >
              ›
            </button>
          </div>

          <label className="field-label u-min-width-140px">
            From Date
            <DatePickerButton
              value={fromDate}
              today={anchorDate}
              ariaLabel="From date"
              showYear
              onChange={(next) => {
                setCustomRange(true);
                setFromDate(next);
              }}
            />
          </label>

          <label className="field-label u-min-width-140px">
            To Date
            <DatePickerButton
              value={toDate}
              today={anchorDate}
              ariaLabel="To date"
              showYear
              onChange={(next) => {
                setCustomRange(true);
                setToDate(next);
              }}
            />
          </label>
        </div>

        <div className="row-wrap u-align-items-flex-end-gap-10px">
          <div className="u-display-grid-gap-4px">
            <span className="text-secondary-xs u-font-weight-700">
              Activity Type
            </span>
            <SegmentedTabs
              ariaLabel="Filter water loss by activity type"
              value={typeFilter}
              onChange={setTypeFilter}
              items={[
                { id: 'all', label: 'All (Backwash + Flushing)' },
                { id: 'backwash', label: 'Backwash' },
                { id: 'flushing', label: 'Flushing' },
              ]}
            />
          </div>

          <label className="field-label wl-location-filter">
            Location / Site
            <select
              className="input"
              aria-label="Filter by location"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
            >
              <option value="all">All Locations ({locationOptions.length})</option>
              {locationOptions.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </label>

          <label className="field-label wl-status-filter">
            Review Status
            <select
              className="input"
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as WaterLossStatusFilter)}
            >
              <option value="all">All Statuses</option>
              <option value="verified">Verified Only</option>
              <option value="unverified">Unverified Only</option>
            </select>
          </label>

          {hasFilters && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setTypeFilter('all');
                setLocationFilter('all');
                setStatusFilter('all');
              }}
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {errMsg && <AlertBanner tone="danger">{errMsg}</AlertBanner>}

      {loading && <div className="card card-pad text-secondary-sm">Loading Backwash &amp; Flushing water loss…</div>}

      {!loading && !errMsg && (
        <>
          {/* KPI Summary Cards */}
          <div className="grid-auto-md u-gap-10px">
            <div className="card card-pad stack-xs">
              <span className="text-secondary-xs">Total Water Loss</span>
              <strong className="tabular-nums u-font-size-24px">
                {totals.totalVolumeM3.toFixed(2)} m³
              </strong>
              <span className="text-secondary-xs">
                {Math.round(totals.totalVolumeM3 * 1000).toLocaleString()} L across {totals.totalRuns} run
                {totals.totalRuns === 1 ? '' : 's'}
              </span>
              <Sparkline points={dailyLossSeries} label="Daily water loss trend" unit="m³" tone="danger" />
            </div>

            <div className="card card-pad stack-xs">
              <span className="text-secondary-xs">MMF / Filter Backwash</span>
              <strong className="tabular-nums wl-kpi-teal">
                {totals.backwashVolumeM3.toFixed(2)} m³
              </strong>
              <span className="text-secondary-xs">
                {totals.backwashRuns} run{totals.backwashRuns === 1 ? '' : 's'} · {backwashPct}% of total
              </span>
            </div>

            <div className="card card-pad stack-xs">
              <span className="text-secondary-xs">Line Flushing</span>
              <strong className="tabular-nums wl-kpi-info">
                {totals.flushingVolumeM3.toFixed(2)} m³
              </strong>
              <span className="text-secondary-xs">
                {totals.flushingRuns} run{totals.flushingRuns === 1 ? '' : 's'} · {flushingPct}% of total
              </span>
            </div>

            <div className="card card-pad stack-xs">
              <span className="text-secondary-xs">Locations Active</span>
              <strong className="tabular-nums u-font-size-24px">
                {totals.locationCount}
              </strong>
              <span
                className={`text-secondary-xs${totals.missingVolumeRuns > 0 ? ' wl-missing-warn' : ''}`}
              >
                {totals.missingVolumeRuns > 0
                  ? `${totals.missingVolumeRuns} legacy/incomplete log${totals.missingVolumeRuns === 1 ? '' : 's'} missing volume`
                  : 'All filtered logs have recorded volume'}
              </span>
            </div>
          </div>

          {/* Summary by Location Table */}
          <div className="card stack-sm u-overflow-hidden">
            <div className="card-pad-sm row-between-wrap wl-card-hdr">
              <div>
                <strong className="u-font-size-14px">Water Loss by Location ({tabulation.byLocation.length})</strong>
                <div className="text-secondary-xs">
                  Click any location row to filter or isolate detailed logs for that site.
                </div>
              </div>
              {locationFilter !== 'all' && (
                <button type="button" className="btn btn-sm" onClick={() => setLocationFilter('all')}>
                  Show All Locations
                </button>
              )}
            </div>

            {tabulation.byLocation.length === 0 ? (
              <div className="card-pad text-secondary-sm">
                No Backwash or Flushing logs found for {formatShortDateRange(fromDate, toDate)} matching your filters.
              </div>
            ) : (
              <div className="u-overflow-x-auto">
                <table className="wl-table">
                  <thead>
                    <tr className="u-background-var-surface-muted">
                      <th>Location / Site</th>
                      <th>Station</th>
                      <th className="wl-num">BW Runs</th>
                      <th className="wl-num">Backwash (m³)</th>
                      <th className="wl-num">FL Runs</th>
                      <th className="wl-num">Flushing (m³)</th>
                      <th className="wl-num">Total Runs</th>
                      <th className="wl-num">Total Loss (m³)</th>
                      <th className="wl-num wl-th-share">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabulation.byLocation.map((loc) => {
                      const active =
                        locationFilter !== 'all' &&
                        normalizeLocationKey(locationFilter) === loc.locationKey;
                      return (
                        <tr
                          key={loc.locationKey}
                          onClick={() =>
                            setLocationFilter((prev) =>
                              prev !== 'all' && normalizeLocationKey(prev) === loc.locationKey
                                ? 'all'
                                : loc.location,
                            )
                          }
                          className={`wl-loc-row${active ? ' is-active' : ''}`}
                        >
                          <td className="wl-cell-bold">{loc.location}</td>
                          <td>
                            <span className="text-secondary-xs">{loc.areaCodes.join(', ') || '—'}</span>
                          </td>
                          <td className="tabular-nums wl-num">
                            {loc.backwashRuns}
                          </td>
                          <td className="tabular-nums wl-num">
                            {loc.backwashVolumeM3.toFixed(2)}
                          </td>
                          <td className="tabular-nums wl-num">
                            {loc.flushingRuns}
                          </td>
                          <td className="tabular-nums wl-num">
                            {loc.flushingVolumeM3.toFixed(2)}
                          </td>
                          <td className="tabular-nums wl-num">
                            {loc.totalRuns}
                          </td>
                          <td className="tabular-nums wl-num wl-cell-strong">
                            {loc.totalVolumeM3.toFixed(2)}
                          </td>
                          <td className="tabular-nums wl-num">
                            <div className="wl-share-cell">
                              <span>{loc.sharePct.toFixed(1)}%</span>
                              <div className="wl-share-track">
                                <div
                                  className="wl-share-fill"
                                  style={{ width: `${Math.min(100, loc.sharePct)}%` }}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="u-4deefd0">
                      <td>Grand Total</td>
                      <td>{totals.locationCount} loc</td>
                      <td className="tabular-nums wl-num">
                        {totals.backwashRuns}
                      </td>
                      <td className="tabular-nums wl-num">
                        {totals.backwashVolumeM3.toFixed(2)}
                      </td>
                      <td className="tabular-nums wl-num">
                        {totals.flushingRuns}
                      </td>
                      <td className="tabular-nums wl-num">
                        {totals.flushingVolumeM3.toFixed(2)}
                      </td>
                      <td className="tabular-nums wl-num">
                        {totals.totalRuns}
                      </td>
                      <td className="tabular-nums wl-num">
                        {totals.totalVolumeM3.toFixed(2)}
                      </td>
                      <td className="tabular-nums wl-num">
                        {totals.totalVolumeM3 > 0 ? '100.0%' : '0.0%'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Detailed Log Table */}
          <div className="card stack-sm u-overflow-hidden">
            <div className="card-pad-sm row-between-wrap wl-card-hdr">
              <strong className="u-font-size-14px">Detailed Backwash &amp; Flushing Logs ({tabulation.entries.length})</strong>
              <span className="text-secondary-xs">
                {formatShortDateRange(fromDate, toDate)}
              </span>
            </div>

            {tabulation.entries.length === 0 ? (
              <div className="card-pad text-secondary-sm">No detailed entries match the current filters.</div>
            ) : (
              <div className="u-overflow-x-auto">
                <table className="wl-table-detail">
                  <thead>
                    <tr className="u-background-var-surface-muted">
                      <th>Date</th>
                      <th>Type</th>
                      <th>Location / Site</th>
                      <th>Station</th>
                      <th>Lead Operator</th>
                      <th>Method / Formula</th>
                      <th className="wl-num">Volume (m³)</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabulation.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="tabular-nums wl-cell-nowrap">
                          {entry.activityDate}
                        </td>
                        <td>
                          <Badge tone={entry.activityType === 'backwash' ? 'ok' : 'info'}>
                            {entry.typeLabel}
                          </Badge>
                        </td>
                        <td className="wl-cell-bold">{entry.location}</td>
                        <td>
                          <span className="text-secondary-xs">{entry.areaCode}</span>
                        </td>
                        <td>{entry.leadOperatorName}</td>
                        <td>
                          <div className="u-font-weight-600">{entry.methodLabel}</div>
                          {entry.basisDetail && (
                            <div className="text-secondary-xs">{entry.basisDetail}</div>
                          )}
                        </td>
                        <td className="tabular-nums wl-num wl-cell-strong">
                          {entry.volumeM3 !== null ? entry.volumeM3.toFixed(2) : '—'}
                        </td>
                        <td>
                          <div className="u-display-grid-gap-2px">
                            <Badge tone={statusTone(entry.status)}>{entry.status}</Badge>
                            {entry.verifiedByName && (
                              <span className="text-secondary-xs">{entry.verifiedByName}</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="u-4deefd0">
                      <td colSpan={6}>
                        Filtered Total ({totals.totalRuns} run{totals.totalRuns === 1 ? '' : 's'})
                      </td>
                      <td className="tabular-nums wl-num">
                        {totals.totalVolumeM3.toFixed(2)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {printOpen && (
        <PrintableWaterLossReport
          orgName={orgName}
          fromDate={fromDate}
          toDate={toDate}
          typeFilter={typeFilter}
          locationFilter={locationFilter}
          statusFilter={statusFilter}
          tabulation={tabulation}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  );
}
