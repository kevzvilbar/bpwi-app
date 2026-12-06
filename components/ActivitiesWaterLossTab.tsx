'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { supabaseBrowser } from '@/lib/supabase/client';
import { formatShortDateRange } from '@/lib/date';
import { DAILY_ACTIVITY_WATER_LOSS_COLUMNS } from '@/lib/query-columns';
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
import { AlertBanner, Badge, SegmentedTabs, Sparkline, type BadgeTone } from '@/components/ui';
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

const CARD_HEADER_BORDER = { borderBottom: '1px solid var(--border-light)' };
const TH_STYLE = {
  padding: '8px 10px',
  textAlign: 'left' as const,
  fontSize: 12,
  fontWeight: 700,
  color: 'var(--text-secondary)',
  borderBottom: '1px solid var(--border)',
  whiteSpace: 'nowrap' as const,
};
const TD_STYLE = {
  padding: '8px 10px',
  fontSize: 12.5,
  borderBottom: '1px solid var(--border-light)',
  verticalAlign: 'middle' as const,
};

function statusTone(status: string): BadgeTone {
  if (status === 'verified') return 'ok';
  if (status === 'flagged') return 'danger';
  return 'info';
}

async function fetchAllClient<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: string }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) return { data: out, error: error.message };
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { data: out, error: '' };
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
      const sb = supabaseBrowser();
      const res = await fetchAllClient<WaterLossRawRow>(async (from, to) => {
        const { data, error } = await sb
          .from('daily_activities')
          .select(DAILY_ACTIVITY_WATER_LOSS_COLUMNS)
          .eq('is_sample', false)
          .in('activity_type', ['backwash', 'flushing'])
          .gte('activity_date', fromDate)
          .lte('activity_date', toDate)
          .order('activity_date', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to);
        return { data: data as WaterLossRawRow[] | null, error };
      });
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
        <div className="row-between-wrap" style={{ gap: 10 }}>
          <div>
            <strong style={{ fontSize: 15 }}>Water Loss Tabulation — Backwash &amp; Flushing</strong>
            <div className="text-secondary-xs">
              Real submitted field logs only (24h sample logs excluded). Separate or filter by location, Backwash, or Flushing.
            </div>
          </div>
          <div className="row-wrap" style={{ gap: 8 }}>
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

        <div className="row-wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
          <div className="row-wrap" style={{ gap: 4, alignItems: 'center' }}>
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
              className="input"
              aria-label="Reporting month"
              value={selectedMonth}
              onChange={(e) => e.target.value && applyMonth(e.target.value)}
              style={{ width: 'auto', minWidth: 140 }}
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

          <label className="field-label" style={{ minWidth: 140 }}>
            From Date
            <input
              type="date"
              className="input"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => {
                if (!e.target.value) return;
                setCustomRange(true);
                setFromDate(e.target.value);
              }}
            />
          </label>

          <label className="field-label" style={{ minWidth: 140 }}>
            To Date
            <input
              type="date"
              className="input"
              aria-label="To date"
              value={toDate}
              onChange={(e) => {
                if (!e.target.value) return;
                setCustomRange(true);
                setToDate(e.target.value);
              }}
            />
          </label>
        </div>

        <div className="row-wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
          <div style={{ display: 'grid', gap: 4 }}>
            <span className="text-secondary-xs" style={{ fontWeight: 700 }}>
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

          <label className="field-label" style={{ flex: '1 1 210px', maxWidth: 300 }}>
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

          <label className="field-label" style={{ minWidth: 170 }}>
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
          <div className="grid-auto-md" style={{ gap: 10 }}>
            <div className="card card-pad stack-xs">
              <span className="text-secondary-xs">Total Water Loss</span>
              <strong style={{ fontSize: 24 }} className="tabular-nums">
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
              <strong style={{ fontSize: 24, color: 'var(--teal)' }} className="tabular-nums">
                {totals.backwashVolumeM3.toFixed(2)} m³
              </strong>
              <span className="text-secondary-xs">
                {totals.backwashRuns} run{totals.backwashRuns === 1 ? '' : 's'} · {backwashPct}% of total
              </span>
            </div>

            <div className="card card-pad stack-xs">
              <span className="text-secondary-xs">Line Flushing</span>
              <strong style={{ fontSize: 24, color: 'var(--info-fg)' }} className="tabular-nums">
                {totals.flushingVolumeM3.toFixed(2)} m³
              </strong>
              <span className="text-secondary-xs">
                {totals.flushingRuns} run{totals.flushingRuns === 1 ? '' : 's'} · {flushingPct}% of total
              </span>
            </div>

            <div className="card card-pad stack-xs">
              <span className="text-secondary-xs">Locations Active</span>
              <strong style={{ fontSize: 24 }} className="tabular-nums">
                {totals.locationCount}
              </strong>
              <span
                className="text-secondary-xs"
                style={{ color: totals.missingVolumeRuns > 0 ? 'var(--warn-fg)' : undefined }}
              >
                {totals.missingVolumeRuns > 0
                  ? `${totals.missingVolumeRuns} legacy/incomplete log${totals.missingVolumeRuns === 1 ? '' : 's'} missing volume`
                  : 'All filtered logs have recorded volume'}
              </span>
            </div>
          </div>

          {/* Summary by Location Table */}
          <div className="card stack-sm" style={{ overflow: 'hidden' }}>
            <div className="card-pad-sm row-between-wrap" style={CARD_HEADER_BORDER}>
              <div>
                <strong style={{ fontSize: 14 }}>Water Loss by Location ({tabulation.byLocation.length})</strong>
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
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 680 }}>
                  <thead>
                    <tr style={{ background: 'var(--surface-muted)' }}>
                      <th style={TH_STYLE}>Location / Site</th>
                      <th style={TH_STYLE}>Station</th>
                      <th style={{ ...TH_STYLE, textAlign: 'right' }}>BW Runs</th>
                      <th style={{ ...TH_STYLE, textAlign: 'right' }}>Backwash (m³)</th>
                      <th style={{ ...TH_STYLE, textAlign: 'right' }}>FL Runs</th>
                      <th style={{ ...TH_STYLE, textAlign: 'right' }}>Flushing (m³)</th>
                      <th style={{ ...TH_STYLE, textAlign: 'right' }}>Total Runs</th>
                      <th style={{ ...TH_STYLE, textAlign: 'right' }}>Total Loss (m³)</th>
                      <th style={{ ...TH_STYLE, textAlign: 'right', minWidth: 110 }}>Share</th>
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
                          style={{
                            cursor: 'pointer',
                            background: active ? 'var(--info-bg)' : undefined,
                          }}
                        >
                          <td style={{ ...TD_STYLE, fontWeight: 700 }}>{loc.location}</td>
                          <td style={TD_STYLE}>
                            <span className="text-secondary-xs">{loc.areaCodes.join(', ') || '—'}</span>
                          </td>
                          <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                            {loc.backwashRuns}
                          </td>
                          <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                            {loc.backwashVolumeM3.toFixed(2)}
                          </td>
                          <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                            {loc.flushingRuns}
                          </td>
                          <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                            {loc.flushingVolumeM3.toFixed(2)}
                          </td>
                          <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                            {loc.totalRuns}
                          </td>
                          <td
                            style={{ ...TD_STYLE, textAlign: 'right', fontWeight: 800 }}
                            className="tabular-nums"
                          >
                            {loc.totalVolumeM3.toFixed(2)}
                          </td>
                          <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                            <div style={{ display: 'grid', gap: 3, justifyItems: 'end' }}>
                              <span>{loc.sharePct.toFixed(1)}%</span>
                              <div
                                style={{
                                  width: 72,
                                  height: 5,
                                  borderRadius: 999,
                                  background: 'var(--surface-muted)',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    width: `${Math.min(100, loc.sharePct)}%`,
                                    height: '100%',
                                    background: 'var(--teal)',
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr style={{ background: 'var(--surface-muted)', fontWeight: 800 }}>
                      <td style={TD_STYLE}>Grand Total</td>
                      <td style={TD_STYLE}>{totals.locationCount} loc</td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                        {totals.backwashRuns}
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                        {totals.backwashVolumeM3.toFixed(2)}
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                        {totals.flushingRuns}
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                        {totals.flushingVolumeM3.toFixed(2)}
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                        {totals.totalRuns}
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                        {totals.totalVolumeM3.toFixed(2)}
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                        {totals.totalVolumeM3 > 0 ? '100.0%' : '0.0%'}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Detailed Log Table */}
          <div className="card stack-sm" style={{ overflow: 'hidden' }}>
            <div className="card-pad-sm row-between-wrap" style={CARD_HEADER_BORDER}>
              <strong style={{ fontSize: 14 }}>Detailed Backwash &amp; Flushing Logs ({tabulation.entries.length})</strong>
              <span className="text-secondary-xs">
                {formatShortDateRange(fromDate, toDate)}
              </span>
            </div>

            {tabulation.entries.length === 0 ? (
              <div className="card-pad text-secondary-sm">No detailed entries match the current filters.</div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 740 }}>
                  <thead>
                    <tr style={{ background: 'var(--surface-muted)' }}>
                      <th style={TH_STYLE}>Date</th>
                      <th style={TH_STYLE}>Type</th>
                      <th style={TH_STYLE}>Location / Site</th>
                      <th style={TH_STYLE}>Station</th>
                      <th style={TH_STYLE}>Lead Operator</th>
                      <th style={TH_STYLE}>Method / Formula</th>
                      <th style={{ ...TH_STYLE, textAlign: 'right' }}>Volume (m³)</th>
                      <th style={TH_STYLE}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tabulation.entries.map((entry) => (
                      <tr key={entry.id}>
                        <td style={{ ...TD_STYLE, whiteSpace: 'nowrap' }} className="tabular-nums">
                          {entry.activityDate}
                        </td>
                        <td style={TD_STYLE}>
                          <Badge tone={entry.activityType === 'backwash' ? 'ok' : 'info'}>
                            {entry.typeLabel}
                          </Badge>
                        </td>
                        <td style={{ ...TD_STYLE, fontWeight: 700 }}>{entry.location}</td>
                        <td style={TD_STYLE}>
                          <span className="text-secondary-xs">{entry.areaCode}</span>
                        </td>
                        <td style={TD_STYLE}>{entry.leadOperatorName}</td>
                        <td style={TD_STYLE}>
                          <div style={{ fontWeight: 600 }}>{entry.methodLabel}</div>
                          {entry.basisDetail && (
                            <div className="text-secondary-xs">{entry.basisDetail}</div>
                          )}
                        </td>
                        <td
                          style={{ ...TD_STYLE, textAlign: 'right', fontWeight: 800 }}
                          className="tabular-nums"
                        >
                          {entry.volumeM3 !== null ? entry.volumeM3.toFixed(2) : '—'}
                        </td>
                        <td style={TD_STYLE}>
                          <div style={{ display: 'grid', gap: 2 }}>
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
                    <tr style={{ background: 'var(--surface-muted)', fontWeight: 800 }}>
                      <td colSpan={6} style={TD_STYLE}>
                        Filtered Total ({totals.totalRuns} run{totals.totalRuns === 1 ? '' : 's'})
                      </td>
                      <td style={{ ...TD_STYLE, textAlign: 'right' }} className="tabular-nums">
                        {totals.totalVolumeM3.toFixed(2)}
                      </td>
                      <td style={TD_STYLE} />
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
