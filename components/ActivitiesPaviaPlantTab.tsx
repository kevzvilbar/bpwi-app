'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase/client';
import { BAG_FILTER_ACTIVITY_TYPE } from '@/lib/bag-filter';
import { CHEMICAL_DOSING_ACTIVITY_TYPE } from '@/lib/chemical-dosing';
import { CHLORINE_REFILL_ACTIVITY_TYPE } from '@/lib/chlorine-refill';
import { STOCK_TRANSFER_ACTIVITY_TYPE } from '@/lib/stock-transfer';
import { currentManilaHHMM } from '@/lib/activity-logger-details';
import { getErrorMessage } from '@/lib/error-utils';
import { enqueueOfflineActivity } from '@/lib/offline-queue';
import type { PmLocationRow } from '@/lib/pm-locations';
import { monthToDateRange, shiftMonth } from '@/lib/water-loss-tabulation';
import {
  buildPaviaAssetHealth,
  buildPaviaPlantCsv,
  buildPaviaPlantSummary,
  buildPaviaStockRunway,
  DEFAULT_PAVIA_PLANT_CONFIG,
  evaluatePaviaPlantAlerts,
  formatPhp,
  isMissingPaviaPlantTableError,
  type PaviaCostRateRow,
  type PaviaDailyReadingRow,
  type PaviaPlantActivityRow,
  type PaviaPlantConfigRow,
} from '@/lib/pavia-plant-ops';
import type {
  LoggerArea,
  LoggerAssignment,
  LoggerOperator,
  LoggerShift,
} from '@/components/useActivityLoggerForm';
import PaviaPlantDashboard from '@/components/pavia-plant/PaviaPlantDashboard';
import { AlertBanner, Badge, EmptyState } from '@/components/ui';

const PaviaDailyReadingModal = dynamic(() => import('@/components/pavia-plant/PaviaDailyReadingModal'), {
  ssr: false,
});
const PaviaCostRatesModal = dynamic(() => import('@/components/pavia-plant/PaviaCostRatesModal'), {
  ssr: false,
});
const PaviaPlantConfigModal = dynamic(() => import('@/components/pavia-plant/PaviaPlantConfigModal'), {
  ssr: false,
});
const ActivityLoggerModal = dynamic(() => import('@/components/ActivityLoggerModal'), {
  ssr: false,
});
const PrintablePaviaPlantReport = dynamic(() => import('@/components/PrintablePaviaPlantReport'), {
  ssr: false,
});

export interface ActivitiesPaviaPlantTabProps {
  anchorDate: string;
  today: string;
  orgId: string;
  orgName: string;
  userId: string;
  role?: string;
  operatorId: string | null;
  canLogReadings: boolean;
  canManageCosts: boolean;
  canLogActivity?: boolean;
  canLogSampleActivity?: boolean;
  operators?: LoggerOperator[];
  areas?: LoggerArea[];
  shifts?: LoggerShift[];
  assignments?: LoggerAssignment[];
  pmLocations?: PmLocationRow[];
  canManagePmLocations?: boolean;
  onPmLocationAdded?: (row: PmLocationRow) => void;
  isCockpitPage?: boolean;
  onTodayReadingSaved?: () => void;
}

const PLANT_ACTIVITY_TYPES = [
  CHEMICAL_DOSING_ACTIVITY_TYPE,
  CHLORINE_REFILL_ACTIVITY_TYPE,
  'backwash',
  BAG_FILTER_ACTIVITY_TYPE,
  'water_sampling',
  'genset_fuel_refill',
  'genset_monitoring',
] as const;

const QUICK_LOG_ACTIONS = [
  { activityType: CHEMICAL_DOSING_ACTIVITY_TYPE, label: '+ PAC / Polymer' },
  { activityType: CHLORINE_REFILL_ACTIVITY_TYPE, label: '+ Chlorine' },
  { activityType: STOCK_TRANSFER_ACTIVITY_TYPE, label: '+ Transfer Stock' },
  { activityType: 'backwash', label: '+ MMF Backwash' },
  { activityType: BAG_FILTER_ACTIVITY_TYPE, label: '+ 5 µm Bag Filter' },
  { activityType: 'water_sampling', label: '+ Water Sample' },
  { activityType: 'genset_fuel_refill', label: '+ Genset Fuel' },
] as const;

interface ConsumableRunwayItemRow {
  id: string;
  code: string | null;
  name?: string;
  unit: string;
  low_stock_threshold: number;
  unit_cost?: number;
}

interface ConsumableSiteBalanceRow {
  site_name: string;
  site_key?: string;
  item_id: string;
  balance: number;
}

const EMPTY_OPERATORS: LoggerOperator[] = [];
const EMPTY_AREAS: LoggerArea[] = [];
const EMPTY_SHIFTS: LoggerShift[] = [];
const EMPTY_ASSIGNMENTS: LoggerAssignment[] = [];
const EMPTY_PM_LOCATIONS: PmLocationRow[] = [];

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

function fmtNum(n: number | null | undefined, dec = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: dec });
}

export default function ActivitiesPaviaPlantTab({
  anchorDate,
  today,
  orgId,
  orgName,
  userId,
  role,
  operatorId,
  canLogReadings,
  canManageCosts,
  canLogActivity,
  canLogSampleActivity,
  operators = EMPTY_OPERATORS,
  areas = EMPTY_AREAS,
  shifts = EMPTY_SHIFTS,
  assignments = EMPTY_ASSIGNMENTS,
  pmLocations = EMPTY_PM_LOCATIONS,
  canManagePmLocations = false,
  onPmLocationAdded,
  isCockpitPage = false,
  onTodayReadingSaved,
}: ActivitiesPaviaPlantTabProps) {
  const initialMonth = /^\d{4}-\d{2}/.test(anchorDate) ? anchorDate.slice(0, 7) : today.slice(0, 7);
  const initialRange = monthToDateRange(initialMonth);

  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [fromDate, setFromDate] = useState<string>(initialRange.from);
  const [toDate, setToDate] = useState<string>(initialRange.to);
  const [customRange, setCustomRange] = useState<boolean>(false);

  const [readings, setReadings] = useState<PaviaDailyReadingRow[]>([]);
  const [priorReading, setPriorReading] = useState<PaviaDailyReadingRow | null>(null);
  const [activities, setActivities] = useState<PaviaPlantActivityRow[]>([]);
  const [rateHistory, setRateHistory] = useState<PaviaCostRateRow[]>([]);
  const [unitCostsByCode, setUnitCostsByCode] = useState<Map<string, number>>(new Map());
  const [plantConfig, setPlantConfig] = useState<PaviaPlantConfigRow>(() => ({
    organization_id: orgId,
    ...DEFAULT_PAVIA_PLANT_CONFIG,
  }));
  const [consumableItems, setConsumableItems] = useState<ConsumableRunwayItemRow[]>([]);
  const [siteBalances, setSiteBalances] = useState<ConsumableSiteBalanceRow[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [schemaMissing, setSchemaMissing] = useState<boolean>(false);
  const [errMsg, setErrMsg] = useState<string>('');
  const [bannerMsg, setBannerMsg] = useState<string>('');

  const [readingModalOpen, setReadingModalOpen] = useState<boolean>(false);
  const [readingModalDate, setReadingModalDate] = useState<string>(today);
  const [ratesModalOpen, setRatesModalOpen] = useState<boolean>(false);
  const [configModalOpen, setConfigModalOpen] = useState<boolean>(false);
  const [quickLoggerType, setQuickLoggerType] = useState<string | null>(null);
  const [localPmLocations, setLocalPmLocations] = useState<PmLocationRow[]>(pmLocations);
  const [printOpen, setPrintOpen] = useState<boolean>(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  useEffect(() => {
    setLocalPmLocations(pmLocations);
  }, [pmLocations]);

  const applyMonth = (ym: string) => {
    setSelectedMonth(ym);
    const range = monthToDateRange(ym);
    setFromDate(range.from);
    setToDate(range.to);
    setCustomRange(false);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrMsg('');
    setSchemaMissing(false);
    try {
      const sb = supabaseBrowser();
      const itemColumns = canManageCosts
        ? 'id, code, name, unit, low_stock_threshold, unit_cost'
        : 'id, code, name, unit, low_stock_threshold';
      const [
        rangeReadingsRes,
        baselineRes,
        actsRes,
        ratesRes,
        itemsRes,
        configRes,
        balancesRes,
      ] = await Promise.all([
        sb
          .from('pavia_plant_daily_readings')
          .select('*')
          .gte('reading_date', fromDate)
          .lte('reading_date', toDate)
          .order('reading_date', { ascending: true }),
        sb
          .from('pavia_plant_daily_readings')
          .select('*')
          .lt('reading_date', fromDate)
          .order('reading_date', { ascending: false })
          .limit(1),
        fetchAllClient<PaviaPlantActivityRow>((from, to) =>
          sb
            .from('daily_activities')
            .select('id, activity_date, activity_type, status, site_or_well, started_at, completed_at, details, is_sample')
            .eq('is_sample', false)
            .in('activity_type', [...PLANT_ACTIVITY_TYPES])
            .gte('activity_date', fromDate)
            .lte('activity_date', toDate)
            .order('activity_date', { ascending: true })
            .range(from, to),
        ),
        canManageCosts
          ? sb.from('pavia_plant_cost_rates').select('*').order('effective_date', { ascending: false })
          : Promise.resolve({ data: [] as PaviaCostRateRow[], error: null }),
        sb.from('consumable_items').select(itemColumns).eq('is_active', true),
        sb.from('pavia_plant_config').select('*').limit(1),
        typeof sb.rpc === 'function'
          ? sb.rpc('get_consumable_site_balances')
          : Promise.resolve({ data: [] as ConsumableSiteBalanceRow[], error: null }),
      ]);

      if (
        isMissingPaviaPlantTableError(rangeReadingsRes.error) ||
        isMissingPaviaPlantTableError(ratesRes.error)
      ) {
        setSchemaMissing(true);
        setLoading(false);
        return;
      }

      if (rangeReadingsRes.error) {
        setErrMsg(rangeReadingsRes.error.message);
      } else {
        setReadings((rangeReadingsRes.data ?? []) as PaviaDailyReadingRow[]);
      }

      if (!baselineRes.error && Array.isArray(baselineRes.data)) {
        setPriorReading((baselineRes.data[0] as PaviaDailyReadingRow | undefined) ?? null);
      } else {
        setPriorReading(null);
      }

      if (actsRes.error) {
        setErrMsg((prev) => prev || actsRes.error);
      } else {
        setActivities(actsRes.data);
      }

      if (canManageCosts && !ratesRes.error) {
        setRateHistory((ratesRes.data ?? []) as PaviaCostRateRow[]);
      } else {
        setRateHistory([]);
      }

      if (!configRes.error && Array.isArray(configRes.data) && configRes.data[0]) {
        setPlantConfig({
          ...DEFAULT_PAVIA_PLANT_CONFIG,
          ...(configRes.data[0] as PaviaPlantConfigRow),
        });
      } else {
        setPlantConfig({
          organization_id: orgId,
          ...DEFAULT_PAVIA_PLANT_CONFIG,
        });
      }

      if (!itemsRes.error && Array.isArray(itemsRes.data)) {
        const parsedItems = itemsRes.data as unknown as ConsumableRunwayItemRow[];
        setConsumableItems(parsedItems);
        if (canManageCosts) {
          const nextMap = new Map<string, number>();
          for (const it of parsedItems) {
            if (it.code && it.unit_cost != null && Number.isFinite(Number(it.unit_cost))) {
              nextMap.set(it.code, Number(it.unit_cost));
            }
          }
          setUnitCostsByCode(nextMap);
        } else {
          setUnitCostsByCode(new Map());
        }
      } else {
        setConsumableItems([]);
        setUnitCostsByCode(new Map());
      }

      if (!balancesRes.error && Array.isArray(balancesRes.data)) {
        setSiteBalances(balancesRes.data as ConsumableSiteBalanceRow[]);
      } else {
        setSiteBalances([]);
      }
    } catch (ex: unknown) {
      setErrMsg(getErrorMessage(ex, 'Failed to load Pavia Plant operations data.'));
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, canManageCosts, orgId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onSynced = () => {
      void loadData();
    };
    window.addEventListener('bpwi-pavia-reading-synced', onSynced);
    return () => window.removeEventListener('bpwi-pavia-reading-synced', onSynced);
  }, [loadData]);

  const summary = useMemo(
    () =>
      buildPaviaPlantSummary({
        fromDate,
        toDate,
        today,
        readings,
        priorReading,
        activities,
        rateHistory: canManageCosts ? rateHistory : [],
        consumableUnitCostsByCode: canManageCosts ? unitCostsByCode : new Map(),
        plantConfig,
      }),
    [fromDate, toDate, today, readings, priorReading, activities, canManageCosts, rateHistory, unitCostsByCode, plantConfig],
  );

  const stockRunway = useMemo(
    () => buildPaviaStockRunway({ summary, items: consumableItems, balances: siteBalances }),
    [summary, consumableItems, siteBalances],
  );

  const alerts = useMemo(
    () =>
      evaluatePaviaPlantAlerts({
        summary,
        config: plantConfig,
        stockRunway,
        nowManilaHHMM: currentManilaHHMM(),
        today,
      }),
    [summary, plantConfig, stockRunway, today],
  );

  const allExistingReadings = useMemo(
    () => (priorReading ? [priorReading, ...readings] : [...readings]),
    [priorReading, readings],
  );

  const assetHealth = useMemo(
    () => buildPaviaAssetHealth({ readings: allExistingReadings, activities, today }),
    [allExistingReadings, activities, today],
  );

  const visibleRows = useMemo(
    () =>
      summary.days
        .filter(
          (d) =>
            d.reading !== null ||
            d.pacKg > 0 ||
            d.polymerKg > 0 ||
            d.chlorineGranKg > 0 ||
            d.chlorineLiqL > 0 ||
            d.backwashM3 > 0 ||
            d.newBagFilters > 0 ||
            d.washedBagFilters > 0 ||
            d.gensetDieselL > 0 ||
            d.rawTurbidityNtu !== null ||
            d.productTurbidityNtu !== null,
        )
        .slice()
        .reverse(),
    [summary.days],
  );

  function openReadingModal(targetDate: string) {
    setReadingModalDate(targetDate);
    setReadingModalOpen(true);
  }

  function handleReadingSaved(saved: PaviaDailyReadingRow, opts?: { offline?: boolean }) {
    setReadings((prev) => {
      const rest = prev.filter((r) => r.id !== saved.id && r.reading_date !== saved.reading_date);
      if (saved.reading_date >= fromDate && saved.reading_date <= toDate) {
        return [...rest, saved].sort((a, b) => a.reading_date.localeCompare(b.reading_date));
      }
      return rest;
    });
    if (saved.reading_date === today) {
      onTodayReadingSaved?.();
    }
    setBannerMsg(
      opts?.offline
        ? `✓ Offline — queued Pavia Plant meter reading for ${saved.reading_date}. It will sync automatically when online.`
        : `✓ Saved Pavia Plant meter reading for ${saved.reading_date}.`,
    );
  }

  async function handleVerifyReading(reading: PaviaDailyReadingRow) {
    if (!canManageCosts) return;
    setVerifyingId(reading.id);
    setErrMsg('');
    try {
      const nowIso = new Date().toISOString();
      const { data, error } = await supabaseBrowser()
        .from('pavia_plant_daily_readings')
        .update({ verified_by: userId, verified_at: nowIso })
        .eq('id', reading.id)
        .select('*')
        .single();
      if (error) {
        setErrMsg(error.message);
        return;
      }
      const updated = data as PaviaDailyReadingRow;
      setReadings((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setBannerMsg(`✓ Verified Pavia Plant meter reading for ${updated.reading_date}.`);
    } catch (ex: unknown) {
      setErrMsg(getErrorMessage(ex, 'Failed to verify meter reading.'));
    } finally {
      setVerifyingId(null);
    }
  }

  function handleExportCsv() {
    const csv = buildPaviaPlantCsv(summary, { includeCosts: canManageCosts });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `bpwi-pavia-plant-${fromDate}_to_${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack-md">
      <div className="card card-pad stack-sm">
        <div className="row-between-wrap" style={{ gap: 10 }}>
          <div>
            <strong style={{ fontSize: 15 }}>Pavia Plant Daily Operations &amp; Water Balance</strong>
            <div className="text-secondary-xs">
              Daily meters (Power, Intake Raw, Pre-MMF, optional Post-BF, Distribution, Free Water) wired with Chemical Dosing, Backwash &amp; 5 µm Bag Filters.
            </div>
          </div>
          <div className="row-wrap" style={{ gap: 8 }}>
            {canLogReadings && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={schemaMissing}
                onClick={() => openReadingModal(today)}
              >
                + Log Daily Meters
              </button>
            )}
            {canManageCosts && (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={schemaMissing}
                  onClick={() => setConfigModalOpen(true)}
                >
                  Plant Settings
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={schemaMissing}
                  onClick={() => setRatesModalOpen(true)}
                >
                  Cost &amp; Tariff Rates
                </button>
              </>
            )}
            <button type="button" className="btn btn-sm" disabled={loading} onClick={handleExportCsv}>
              Export CSV
            </button>
            <button type="button" className="btn btn-sm" disabled={loading} onClick={() => setPrintOpen(true)}>
              Print / Save PDF
            </button>
            {!isCockpitPage && (
              <Link href="/pavia-plant" className="btn btn-sm">
                Open Full Cockpit ↗
              </Link>
            )}
          </div>
        </div>

        {(canLogActivity ?? canLogReadings) && operators.length > 0 && (
          <div className="field-subpanel stack-xs">
            <div className="text-secondary-xs font-bold">Unified Daily Check-In (Pavia Plant)</div>
            <div className="row-wrap" style={{ gap: 6 }}>
              {QUICK_LOG_ACTIONS.map((qa) => (
                <button
                  key={qa.activityType}
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setQuickLoggerType(qa.activityType)}
                >
                  {qa.label}
                </button>
              ))}
            </div>
          </div>
        )}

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
              aria-label="Monitoring month"
              value={selectedMonth}
              onChange={(e) => e.target.value && applyMonth(e.target.value)}
              style={{ width: 'auto' }}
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

          {customRange ? (
            <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
              <input
                type="date"
                className="input"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => e.target.value && setFromDate(e.target.value)}
                style={{ width: 'auto' }}
              />
              <span className="text-secondary-xs">to</span>
              <input
                type="date"
                className="input"
                aria-label="To date"
                value={toDate}
                onChange={(e) => e.target.value && setToDate(e.target.value)}
                style={{ width: 'auto' }}
              />
            </div>
          ) : (
            <button type="button" className="btn btn-sm" onClick={() => setCustomRange(true)}>
              Custom date range ({fromDate} → {toDate})
            </button>
          )}
        </div>
      </div>

      {schemaMissing && (
        <AlertBanner tone="warn">
          <strong>Setup Notice:</strong> Apply migration <code>046_pavia_plant_ops_and_bag_filters.sql</code> in Supabase to enable daily Pavia Plant meter storage and rate history.
        </AlertBanner>
      )}
      {errMsg && <AlertBanner tone="danger">{errMsg}</AlertBanner>}
      {bannerMsg && (
        <AlertBanner tone="ok" onDismiss={() => setBannerMsg('')}>
          {bannerMsg}
        </AlertBanner>
      )}

      <PaviaPlantDashboard
        summary={summary}
        alerts={alerts}
        stockRunway={stockRunway}
        assetHealth={assetHealth}
        today={today}
        canLogReadings={canLogReadings && !schemaMissing}
        canManageCosts={canManageCosts}
        onLogMissingDate={openReadingModal}
      />

      {/* Daily Operations Breakdown */}
      <div className="card card-pad stack-sm">
        <div className="row-between-wrap">
          <div>
            <strong style={{ fontSize: 14 }}>Daily Operations &amp; Meter Log ({visibleRows.length} day{visibleRows.length === 1 ? '' : 's'})</strong>
            <div className="text-secondary-xs">
              First baseline day establishes starting meter index; daily deltas begin on day 2.
            </div>
          </div>
        </div>

        {loading ? (
          <div className="text-secondary-xs">Loading Pavia Plant data…</div>
        ) : visibleRows.length === 0 ? (
          <EmptyState
            title="No Pavia Plant readings or dosing logs for this period"
            description="Click + Log Daily Meters above to record today's readings."
          />
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="responsive-cards">
              {visibleRows.map((d) => {
                const canEditRow =
                  Boolean(d.reading) &&
                  (canManageCosts || (canLogReadings && !d.reading?.verified_by));
                const photoCount = d.reading?.meter_photo_urls?.length ?? 0;
                return (
                  <div key={`card-${d.date}`} className="field-subpanel stack-xs">
                    <div className="row-between-wrap">
                      <strong>{d.date}</strong>
                      <div className="row-wrap" style={{ gap: 6 }}>
                        {photoCount > 0 && (
                          <Badge tone="info" size="sm">
                            📷 {photoCount}
                          </Badge>
                        )}
                        {d.reading ? (
                          <Badge tone={d.reading.verified_by ? 'ok' : 'info'} size="sm">
                            {d.reading.verified_by ? 'Verified' : 'Logged'}
                          </Badge>
                        ) : (
                          <Badge tone="warn" size="sm">Meter Missing</Badge>
                        )}
                      </div>
                    </div>
                    <div className="text-secondary-xs tabular-nums">
                      Power: <strong>{fmtNum(d.powerKwh, 1)} kWh</strong> · Genset Diesel:{' '}
                      <strong>{fmtNum(d.gensetDieselL, 1)} L</strong> · Intake:{' '}
                      <strong>{fmtNum(d.intakeRawM3, 1)} m³</strong> · Pre-MMF:{' '}
                      <strong>{fmtNum(d.preMmfM3, 1)} m³</strong> · Dist:{' '}
                      <strong>{fmtNum(d.distributionM3, 1)} m³</strong> · Free:{' '}
                      <strong>{fmtNum(d.freeWaterM3, 1)} m³</strong>
                    </div>
                    <div className="text-secondary-xs tabular-nums">
                      BW: {fmtNum(d.backwashM3, 1)} m³ · PAC: {fmtNum(d.pacKg, 1)} kg · Poly:{' '}
                      {fmtNum(d.polymerKg, 1)} kg · 5 µm Bags: {d.newBagFilters} new / {d.washedBagFilters} washed
                    </div>
                    {canManageCosts && (
                      <div className="text-xs font-bold tabular-nums">
                        Prod (Chem+Power+Diesel): {formatPhp(d.productionCostPhp)} · Diesel:{' '}
                        {formatPhp(d.gensetDieselCostPhp)} · New Bags: {formatPhp(d.newBagFilterCostPhp)} · ₱/m³ (Dist):{' '}
                        {formatPhp(d.costPerDistM3)}
                      </div>
                    )}
                    <div className="row-wrap" style={{ gap: 6 }}>
                      {canEditRow && d.reading && (
                        <button type="button" className="btn btn-sm" onClick={() => openReadingModal(d.date)}>
                          Edit Meters
                        </button>
                      )}
                      {!d.reading && canLogReadings && (
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => openReadingModal(d.date)}>
                          Log Meters
                        </button>
                      )}
                      {canManageCosts && d.reading && !d.reading.verified_by && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          disabled={verifyingId === d.reading.id}
                          onClick={() => void handleVerifyReading(d.reading!)}
                        >
                          {verifyingId === d.reading.id ? 'Verifying…' : 'Verify'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="responsive-table-wrap scroll-x">
              <table className="data-table data-table-sticky">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th style={{ textAlign: 'right' }}>Power (kWh)</th>
                    <th style={{ textAlign: 'right' }}>Diesel (L)</th>
                    <th style={{ textAlign: 'right' }}>Intake (m³)</th>
                    <th style={{ textAlign: 'right' }}>Pre-MMF (m³)</th>
                    <th style={{ textAlign: 'right' }}>Dist (m³)</th>
                    <th style={{ textAlign: 'right' }}>Free (m³)</th>
                    <th style={{ textAlign: 'right' }}>BW (m³)</th>
                    <th style={{ textAlign: 'right' }}>PAC / Poly (kg)</th>
                    <th style={{ textAlign: 'right' }}>Cl₂ (kg/L)</th>
                    <th style={{ textAlign: 'right' }}>Bags (N/W)</th>
                    {canManageCosts && (
                      <>
                        <th style={{ textAlign: 'right' }}>Chem ₱</th>
                        <th style={{ textAlign: 'right' }}>Power ₱</th>
                        <th style={{ textAlign: 'right' }}>Diesel ₱</th>
                        <th style={{ textAlign: 'right' }}>Prod ₱</th>
                        <th style={{ textAlign: 'right' }}>New Bags ₱</th>
                        <th style={{ textAlign: 'right' }}>₱/m³ (Dist / Total)</th>
                      </>
                    )}
                    <th style={{ textAlign: 'right' }}>Status / Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((d) => {
                    const canEditRow =
                      Boolean(d.reading) &&
                      (canManageCosts || (canLogReadings && !d.reading?.verified_by));
                    const photoCount = d.reading?.meter_photo_urls?.length ?? 0;
                    return (
                      <tr key={d.date}>
                        <td className="tabular-nums" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {d.date}
                          {!d.reading && <div className="text-secondary-xs">Baseline/No reading</div>}
                        </td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.powerKwh, 1)}</td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.gensetDieselL, 1)}</td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.intakeRawM3, 1)}</td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.preMmfM3, 1)}</td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.distributionM3, 1)}</td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.freeWaterM3, 1)}</td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.backwashM3, 1)}</td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>
                          {fmtNum(d.pacKg, 1)} / {fmtNum(d.polymerKg, 1)}
                        </td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>
                          {d.chlorineGranKg > 0 || d.chlorineLiqL > 0
                            ? `${fmtNum(d.chlorineGranKg, 1)}/${fmtNum(d.chlorineLiqL, 1)}`
                            : '0'}
                        </td>
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>
                          {d.newBagFilters} / {d.washedBagFilters}
                        </td>
                        {canManageCosts && (
                          <>
                            <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatPhp(d.totalChemCostPhp)}</td>
                            <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatPhp(d.powerCostPhp)}</td>
                            <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatPhp(d.gensetDieselCostPhp)}</td>
                            <td className="tabular-nums" style={{ textAlign: 'right', fontWeight: 700 }}>
                              {formatPhp(d.productionCostPhp)}
                            </td>
                            <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatPhp(d.newBagFilterCostPhp)}</td>
                            <td className="tabular-nums" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              {formatPhp(d.costPerDistM3)} / {formatPhp(d.costPerDeliveredM3)}
                            </td>
                          </>
                        )}
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div className="row-wrap" style={{ justifyContent: 'flex-end', gap: 6 }}>
                            {photoCount > 0 && (
                              <Badge tone="info" size="sm">
                                📷 {photoCount}
                              </Badge>
                            )}
                            {d.reading ? (
                              <Badge tone={d.reading.verified_by ? 'ok' : 'info'} size="sm">
                                {d.reading.verified_by ? 'Verified' : 'Logged'}
                              </Badge>
                            ) : (
                              canLogReadings && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  onClick={() => openReadingModal(d.date)}
                                >
                                  Log
                                </button>
                              )
                            )}
                            {canEditRow && (
                              <button type="button" className="btn btn-sm" onClick={() => openReadingModal(d.date)}>
                                Edit
                              </button>
                            )}
                            {canManageCosts && d.reading && !d.reading.verified_by && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={verifyingId === d.reading.id}
                                onClick={() => void handleVerifyReading(d.reading!)}
                              >
                                {verifyingId === d.reading.id ? '…' : 'Verify'}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <PaviaDailyReadingModal
        open={readingModalOpen}
        orgId={orgId}
        userId={userId}
        operatorId={operatorId}
        today={today}
        initialDate={readingModalDate}
        existingReadings={allExistingReadings}
        plantConfig={plantConfig}
        onClose={() => setReadingModalOpen(false)}
        onSaved={handleReadingSaved}
      />

      {canManageCosts && (
        <>
          <PaviaPlantConfigModal
            open={configModalOpen}
            orgId={orgId}
            config={plantConfig}
            onClose={() => setConfigModalOpen(false)}
            onSaved={(nextCfg) => {
              setPlantConfig(nextCfg);
              setBannerMsg('✓ Updated Pavia Plant technical configuration.');
            }}
          />
          <PaviaCostRatesModal
            open={ratesModalOpen}
            orgId={orgId}
            today={today}
            rates={rateHistory}
            onClose={() => setRatesModalOpen(false)}
            onRatesUpdated={setRateHistory}
          />
        </>
      )}

      {quickLoggerType && (
        <ActivityLoggerModal
          open={Boolean(quickLoggerType)}
          role={role}
          sampleOnly={!(canLogActivity ?? canLogReadings)}
          canLogSample={Boolean(canLogSampleActivity)}
          orgId={orgId}
          userId={userId}
          operatorId={operatorId}
          date={today}
          operators={operators}
          areas={areas}
          shifts={shifts}
          assignments={assignments}
          initialActivityType={quickLoggerType}
          initialSiteOrWell="Pavia Plant"
          pmLocations={localPmLocations}
          canManagePmLocations={canManagePmLocations}
          onPmLocationAdded={(row) => {
            setLocalPmLocations((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]));
            onPmLocationAdded?.(row);
          }}
          onQueuedOffline={async (
            payload: Record<string, unknown>,
            opts?: { editingId?: string | null; expectedUpdatedAt?: string | null },
          ) => {
            await enqueueOfflineActivity(payload, userId, opts);
          }}
          onClose={() => setQuickLoggerType(null)}
          onSaved={(savedAct, opts) => {
            setQuickLoggerType(null);
            if (!opts?.offline && savedAct) {
              if (savedAct.activity_date >= fromDate && savedAct.activity_date <= toDate && !savedAct.is_sample) {
                setActivities((prev) => {
                  const nextRow: PaviaPlantActivityRow = {
                    id: savedAct.id,
                    activity_date: savedAct.activity_date,
                    activity_type: savedAct.activity_type,
                    status: savedAct.status,
                    site_or_well: savedAct.site_or_well,
                    started_at: savedAct.started_at,
                    completed_at: savedAct.completed_at,
                    details: savedAct.details,
                    is_sample: savedAct.is_sample,
                  };
                  return prev.some((x) => x.id === savedAct.id)
                    ? prev.map((x) => (x.id === savedAct.id ? nextRow : x))
                    : [...prev, nextRow];
                });
              }
              if (savedAct.activity_type === STOCK_TRANSFER_ACTIVITY_TYPE) {
                void loadData();
              }
              setBannerMsg('✓ Logged Pavia Plant activity.');
            } else {
              setBannerMsg('✓ Offline — queued Pavia Plant activity.');
            }
          }}
        />
      )}

      {printOpen && (
        <PrintablePaviaPlantReport
          orgName={orgName}
          fromDate={fromDate}
          toDate={toDate}
          canManageCosts={canManageCosts}
          summary={summary}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  );
}
