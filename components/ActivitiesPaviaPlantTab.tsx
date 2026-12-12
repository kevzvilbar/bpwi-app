'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { supabaseBrowser } from '@/lib/supabase/client';
import { BAG_FILTER_ACTIVITY_TYPE } from '@/lib/bag-filter';
import { CHEMICAL_DOSING_ACTIVITY_TYPE } from '@/lib/chemical-dosing';
import { CHLORINE_REFILL_ACTIVITY_TYPE } from '@/lib/chlorine-refill';
import { DESLUDGING_ACTIVITY_TYPE } from '@/lib/desludging';
import { STOCK_TRANSFER_ACTIVITY_TYPE } from '@/lib/stock-transfer';
import { PLANT_METER_REPAIR_ACTIVITY_TYPE } from '@/lib/activities/plant-meter-repair';
import { currentManilaHHMM } from '@/lib/activity-logger-details';
import { getErrorMessage } from '@/lib/error-utils';
import { enqueueOfflineActivity } from '@/lib/offline-queue';
import type { PmLocationRow } from '@/lib/pm-locations';
import { monthToDateRange } from '@/lib/water-loss-tabulation';
import { PAVIA_COST_RATE_COLUMNS, PAVIA_DAILY_READING_COLUMNS, PAVIA_PLANT_CONFIG_COLUMNS } from '@/lib/query-columns';
import {
  buildPaviaAssetHealth,
  buildPaviaPlantCsv,
  buildPaviaPlantSummary,
  buildPaviaStockRunway,
  DEFAULT_PAVIA_PLANT_CONFIG,
  evaluatePaviaPlantAlerts,
  isMissingPaviaPlantTableError,
  type PaviaCostRateRow,
  type PaviaDailyReadingRow,
  type PaviaPlantActivityRow,
  type PaviaPlantConfigRow,
} from '@/lib/pavia-plant-ops';
import { fetchAllPaged, fetchPaviaReadingWindow } from '@/lib/pavia-readings-api';
import { fetchPaviaMeterRemarks } from '@/lib/pavia-meter-remarks-api';
import type { LoggerArea, LoggerAssignment, LoggerOperator, LoggerShift } from '@/components/useActivityLoggerForm';
import PaviaPlantDashboard from '@/components/pavia-plant/PaviaPlantDashboard';
import PaviaPlantHeaderBar from '@/components/pavia-plant/PaviaPlantHeaderBar';
import PaviaPlantDailyLogSection from '@/components/pavia-plant/PaviaPlantDailyLogSection';
import { usePaviaMeterRemarks } from '@/components/pavia-plant/usePaviaMeterRemarks';
import { AlertBanner, SegmentedTabs } from '@/components/ui';
import PaviaMeterRemarkStrip from '@/components/pavia-plant/PaviaMeterRemarkStrip';

const PaviaDailyReadingModal = dynamic(() => import('@/components/pavia-plant/PaviaDailyReadingModal'), { ssr: false });
const PumpFrequencyMonitorModal = dynamic(() => import('@/components/pump/PumpFrequencyMonitorModal'), { ssr: false });
const PaviaCostRatesModal = dynamic(() => import('@/components/pavia-plant/PaviaCostRatesModal'), { ssr: false });
const PaviaPlantConfigModal = dynamic(() => import('@/components/pavia-plant/PaviaPlantConfigModal'), { ssr: false });
const PaviaMeterRemarkModal = dynamic(() => import('@/components/pavia-plant/PaviaMeterRemarkModal'), { ssr: false });
const ActivityLoggerModal = dynamic(() => import('@/components/ActivityLoggerModal'), { ssr: false });
const PrintablePaviaPlantReport = dynamic(() => import('@/components/PrintablePaviaPlantReport'), { ssr: false });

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
  /** Open today's daily-meters modal as soon as the tab mounts (used by the "meter due" banner). */
  openReadingOnMount?: boolean;
}

const PLANT_ACTIVITY_TYPES = [
  CHEMICAL_DOSING_ACTIVITY_TYPE, CHLORINE_REFILL_ACTIVITY_TYPE, 'backwash', DESLUDGING_ACTIVITY_TYPE,
  BAG_FILTER_ACTIVITY_TYPE, PLANT_METER_REPAIR_ACTIVITY_TYPE, 'water_sampling', 'pump_monitoring',
  'tank_cleaning', 'genset_fuel_refill', 'genset_monitoring',
] as const;

interface ConsumableRunwayItemRow { id: string; code: string | null; name?: string; unit: string; low_stock_threshold: number; unit_cost?: number; }
interface ConsumableSiteBalanceRow { site_name: string; site_key?: string; item_id: string; balance: number; }

const EMPTY_OPERATORS: LoggerOperator[] = [];
const EMPTY_AREAS: LoggerArea[] = [];
const EMPTY_SHIFTS: LoggerShift[] = [];
const EMPTY_ASSIGNMENTS: LoggerAssignment[] = [];
const EMPTY_PM_LOCATIONS: PmLocationRow[] = [];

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
  openReadingOnMount = false,
}: ActivitiesPaviaPlantTabProps) {
  const initialMonth = /^\d{4}-\d{2}/.test(anchorDate) ? anchorDate.slice(0, 7) : today.slice(0, 7);
  const initialRange = monthToDateRange(initialMonth);

  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [fromDate, setFromDate] = useState<string>(initialRange.from);
  const [toDate, setToDate] = useState<string>(initialRange.to);
  const [customRange, setCustomRange] = useState<boolean>(false);

  const [readings, setReadings] = useState<PaviaDailyReadingRow[]>([]);
  const [priorReading, setPriorReading] = useState<PaviaDailyReadingRow | null>(null);
  // First reading after the range: closes the last row's window (rows are dated by operating day).
  const [nextReading, setNextReading] = useState<PaviaDailyReadingRow | null>(null);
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
  const [pumpMonitorOpen, setPumpMonitorOpen] = useState<boolean>(false);
  const [configModalOpen, setConfigModalOpen] = useState<boolean>(false);
  const [quickLoggerType, setQuickLoggerType] = useState<string | null>(null);
  const [quickLoggerMeterKey, setQuickLoggerMeterKey] = useState<string | null>(null);
  const [localPmLocations, setLocalPmLocations] = useState<PmLocationRow[]>(pmLocations);
  const [printOpen, setPrintOpen] = useState<boolean>(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  // Heads/Admins get an Analysis tab; operators only see the status view, with today's log ahead of the KPIs.
  const [paviaView, setPaviaView] = useState<'status' | 'analysis'>('status');
  const canViewAnalysis = canManageCosts;
  const activeView = canViewAnalysis ? paviaView : 'status';
  const remarksCtrl = usePaviaMeterRemarks({ orgId, userId, canConfirmRemarks: canManageCosts, getClient: supabaseBrowser, onBanner: setBannerMsg });
  const { setRemarks } = remarksCtrl;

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
      const [readingWindow, actsRes, ratesRes, itemsRes, configRes, balancesRes, remarksRes] = await Promise.all([
        fetchPaviaReadingWindow(sb, fromDate, toDate),
        fetchAllPaged<PaviaPlantActivityRow>((from, to) =>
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
          ? sb.from('pavia_plant_cost_rates').select(PAVIA_COST_RATE_COLUMNS).order('effective_date', { ascending: false })
          : Promise.resolve({ data: [] as PaviaCostRateRow[], error: null }),
        sb.from('consumable_items').select(itemColumns).eq('is_active', true),
        sb.from('pavia_plant_config').select(PAVIA_PLANT_CONFIG_COLUMNS).limit(1),
        typeof sb.rpc === 'function'
          ? sb.rpc('get_consumable_site_balances')
          : Promise.resolve({ data: [] as ConsumableSiteBalanceRow[], error: null }),
        fetchPaviaMeterRemarks(sb),
      ]);

      const rangeReadingsRes = readingWindow.range;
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

      setPriorReading(readingWindow.prior);
      setNextReading(readingWindow.next);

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
      if (!remarksRes.error) {
        setRemarks(remarksRes.data);
      }
    } catch (ex: unknown) {
      setErrMsg(getErrorMessage(ex, 'Failed to load Pavia Plant operations data.'));
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, canManageCosts, orgId, setRemarks]);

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
        nextReading,
        alignToOperatingDay: true,
        activities,
        rateHistory: canManageCosts ? rateHistory : [],
        consumableUnitCostsByCode: canManageCosts ? unitCostsByCode : new Map(),
        plantConfig,
      }),
    [fromDate, toDate, today, readings, priorReading, nextReading, activities, canManageCosts, rateHistory, unitCostsByCode, plantConfig],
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
            d.chlorineReagentPcs > 0 ||
            d.backwashM3 > 0 ||
            d.backwashRuns > 0 ||
            d.newBagFilters > 0 ||
            d.washedBagFilters > 0 ||
            d.washedReturnedBagFilters > 0 ||
            d.gensetDieselL > 0 ||
            d.rawTurbidityNtu !== null ||
            d.productTurbidityNtu !== null ||
            d.rawTdsPpm !== null ||
            d.productTdsPpm !== null,
        )
        .slice()
        .reverse(),
    [summary.days],
  );

  useEffect(() => {
    if (openReadingOnMount && canLogReadings) {
      setReadingModalDate(today);
      setReadingModalOpen(true);
    }
    if (openReadingOnMount && typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.has('log')) {
        params.delete('log');
        const qs = params.toString();
        window.history.replaceState(
          window.history.state,
          '',
          qs ? `${window.location.pathname}?${qs}` : window.location.pathname,
        );
      }
    }
    // Only on mount: the flag is a one-shot request from the banner.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    if (saved.reading_date > toDate) {
      setNextReading((prev) => (prev && prev.reading_date < saved.reading_date ? prev : saved));
    }
    if (saved.reading_date === today) {
      onTodayReadingSaved?.();
    }
    if (!opts?.offline) {
      void remarksCtrl.reloadRemarks();
    }
    setBannerMsg(
      opts?.offline
        ? `✓ Offline — queued Pavia Plant meter reading for ${saved.reading_date}. It will sync automatically when online.`
        : `✓ Saved Pavia Plant meter reading for ${saved.reading_date}.`,
    );
  }

  const canLogRepair = Boolean(canLogActivity ?? canLogReadings) && operators.length > 0;
  function openMeterRepairLogger(meterKey: string) {
    remarksCtrl.closeModal();
    setQuickLoggerMeterKey(meterKey);
    setQuickLoggerType(PLANT_METER_REPAIR_ACTIVITY_TYPE);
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
        .select(PAVIA_DAILY_READING_COLUMNS)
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
    const csv = buildPaviaPlantCsv(summary, { includeCosts: canManageCosts, config: plantConfig });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `bpwi-pavia-plant-${fromDate}_to_${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack-md pavia-plant-shell">
      <PaviaPlantHeaderBar
        today={today}
        selectedMonth={selectedMonth}
        fromDate={fromDate}
        toDate={toDate}
        customRange={customRange}
        loading={loading}
        schemaMissing={schemaMissing}
        canLogReadings={canLogReadings}
        canManageCosts={canManageCosts}
        showQuickLog={Boolean(canLogActivity ?? canLogReadings) && operators.length > 0}
        isCockpitPage={isCockpitPage}
        readingDue={!summary.compliance.todayLogged}
        onLogDailyMeters={() => openReadingModal(today)}
        onOpenConfig={() => setConfigModalOpen(true)}
        onOpenRates={() => setRatesModalOpen(true)}
        onOpenPumpMonitor={() => setPumpMonitorOpen(true)}
        onExportCsv={handleExportCsv}
        onPrint={() => setPrintOpen(true)}
        onQuickLog={setQuickLoggerType}
        onApplyMonth={applyMonth}
        onSetCustomRange={setCustomRange}
        onSetFromDate={setFromDate}
        onSetToDate={setToDate}
      />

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

      <PaviaMeterRemarkStrip
        remarks={remarksCtrl.remarks}
        plantConfig={plantConfig}
        canConfirmRemarks={canManageCosts}
        canLogRepair={canLogRepair}
        onInspectRemark={remarksCtrl.openInspectRemark}
        onLogMeterRepair={openMeterRepairLogger}
      />

      {canViewAnalysis && (
        <SegmentedTabs
          ariaLabel="Pavia Plant views"
          size="sm"
          value={paviaView}
          onChange={setPaviaView}
          items={[
            { id: 'status', label: 'Plant status & log' },
            { id: 'analysis', label: 'Analysis' },
          ]}
        />
      )}

      <PaviaPlantDashboard
        view={activeView}
        logFirst={!canViewAnalysis}
        summary={summary}
        alerts={alerts}
        stockRunway={stockRunway}
        assetHealth={assetHealth}
        plantConfig={plantConfig}
        today={today}
        canLogReadings={canLogReadings && !schemaMissing}
        canManageCosts={canManageCosts}
        onLogMissingDate={openReadingModal}
        logSlot={
          <PaviaPlantDailyLogSection
            hideRemarkStrip
            visibleRows={visibleRows}
            plantConfig={plantConfig}
            loading={loading}
            canLogReadings={canLogReadings}
            canManageCosts={canManageCosts}
            verifyingId={verifyingId}
            onOpenReadingModal={openReadingModal}
            onVerifyReading={(reading) => void handleVerifyReading(reading)}
            operatingDayAlignment
            remarks={remarksCtrl.remarks}
            canConfirmRemarks={canManageCosts}
            canLogRepair={canLogRepair}
            onConfirmFlag={remarksCtrl.openConfirmFlag}
            onInspectRemark={remarksCtrl.openInspectRemark}
            onLogMeterRepair={openMeterRepairLogger}
          />
        }
      />

      <PaviaMeterRemarkModal
        target={remarksCtrl.modalTarget}
        plantConfig={plantConfig}
        canLogRepair={canLogRepair}
        saving={remarksCtrl.saving}
        errorMsg={remarksCtrl.errorMsg}
        onClose={remarksCtrl.closeModal}
        onSave={remarksCtrl.handleSave}
        onResolve={remarksCtrl.handleResolve}
        onLogRepair={openMeterRepairLogger}
      />

      <PaviaDailyReadingModal
        open={readingModalOpen}
        orgId={orgId}
        userId={userId}
        operatorId={operatorId}
        operators={operators}
        today={today}
        initialDate={readingModalDate}
        existingReadings={allExistingReadings}
        activities={activities}
        plantConfig={plantConfig}
        openRemarksByMeter={remarksCtrl.openRemarksByMeter}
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
            powerMeterMultiplier={plantConfig.power_meter_multiplier}
            unitCostsByCode={unitCostsByCode}
            onOpenPlantSettings={() => {
              setRatesModalOpen(false);
              setConfigModalOpen(true);
            }}
            onClose={() => setRatesModalOpen(false)}
            onRatesUpdated={setRateHistory}
          />
        </>
      )}

      {pumpMonitorOpen && (
        <PumpFrequencyMonitorModal open onClose={() => setPumpMonitorOpen(false)} initialSite="Pavia Plant" />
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
          initialPlantMeterKey={quickLoggerMeterKey ?? undefined}
          pmLocations={localPmLocations}
          canManagePmLocations={canManagePmLocations}
          onPmLocationAdded={(row) => {
            setLocalPmLocations((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]));
            onPmLocationAdded?.(row);
          }}
          onQueuedOffline={async (payload: Record<string, unknown>, opts?: { editingId?: string | null; expectedUpdatedAt?: string | null }) => {
            await enqueueOfflineActivity(payload, userId, opts);
          }}
          onClose={() => {
            setQuickLoggerType(null);
            setQuickLoggerMeterKey(null);
          }}
          onSaved={(savedAct, opts) => {
            setQuickLoggerType(null);
            setQuickLoggerMeterKey(null);
            if (!opts?.offline && savedAct) {
              if (savedAct.activity_date >= fromDate && savedAct.activity_date <= toDate && !savedAct.is_sample) {
                setActivities((prev) => {
                  const nextRow: PaviaPlantActivityRow = {
                    id: savedAct.id, activity_date: savedAct.activity_date, activity_type: savedAct.activity_type,
                    status: savedAct.status, site_or_well: savedAct.site_or_well, started_at: savedAct.started_at,
                    completed_at: savedAct.completed_at, details: savedAct.details, is_sample: savedAct.is_sample,
                  };
                  return prev.some((x) => x.id === savedAct.id) ? prev.map((x) => (x.id === savedAct.id ? nextRow : x)) : [...prev, nextRow];
                });
              }
              if (savedAct.activity_type === STOCK_TRANSFER_ACTIVITY_TYPE) void loadData();
              if (savedAct.activity_type === PLANT_METER_REPAIR_ACTIVITY_TYPE && !savedAct.is_sample) void remarksCtrl.reloadRemarks();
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
          plantConfig={plantConfig}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  );
}
