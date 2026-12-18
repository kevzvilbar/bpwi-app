import { isPaviaPlantSite } from '../chemical-dosing.ts';
import {
  BAG_FILTER_ACTIVITY_TYPE,
  extractBagFilterCounts,
  PAVIA_BAG_FILTER_HOUSINGS,
} from '../bag-filter.ts';
import { CHLORINE_REAGENT_ITEM_CODE } from '../chlorine-reagent.ts';
import {
  DESLUDGING_ACTIVITY_TYPE,
  extractDesludgingSummary,
  isDesludgingSite,
} from '../desludging.ts';
import { extractBackwashWaterLoss } from '../water-loss-tabulation.ts';
import { backwashIncludesUnit, parseBackwashUnits, PAVIA_MMF_UNITS, resolveRawBackwashUnits } from '../backwash-units.ts';
import { evaluateWaterQualityComplianceAlerts } from '../water-quality.ts';
import { isoDayDiff, nonNegNum, optNonNegNum, round2, round3 } from './meters-and-rates.ts';
import {
  DEFAULT_PAVIA_PLANT_CONFIG,
  type PaviaAssetHealth,
  type PaviaBfHousingHealth,
  type PaviaDailyReadingRow,
  type PaviaMmfUnitHealth,
  type PaviaPlantActivityRow,
  type PaviaPlantAlert,
  type PaviaPlantConfigRow,
  type PaviaPlantSummary,
  type PaviaProductTankLevels,
  type PaviaStockRunwayItem,
  type PumpDutyMode,
} from './types.ts';

const PAVIA_RUNWAY_CODES = [
  { code: 'PAC', label: 'Poly Aluminum Chloride (PAC)', defaultUnit: 'kg' },
  { code: 'POLYMER_CATIONIC', label: 'Polymer (Cationic)', defaultUnit: 'kg' },
  { code: 'CHLORINE_GRAN', label: 'Chlorine (Granules)', defaultUnit: 'kg' },
  { code: CHLORINE_REAGENT_ITEM_CODE, label: 'Cl₂ DPD Reagents', defaultUnit: 'pcs' },
  { code: 'BAG_FILTER_5UM', label: 'Bag Filter — 5 µm (New)', defaultUnit: 'pcs' },
  { code: 'BAG_FILTER_5UM_WASHED', label: 'Bag Filter — 5 µm (Washed Ready)', defaultUnit: 'pcs' },
] as const;

/**
 * Estimates days of remaining stock at Pavia Plant using current inventory balances
 * divided by average daily burn over active operating days in `summary`.
 */
export function buildPaviaStockRunway(params: {
  summary: PaviaPlantSummary;
  balances: ReadonlyArray<{ site_name: string; site_key?: string; item_id: string; balance: number }>;
  items: ReadonlyArray<{ id: string; code: string | null; name?: string; unit: string; low_stock_threshold: number }>;
}): PaviaStockRunwayItem[] {
  const { summary, balances, items } = params;
  const itemByCode = new Map(items.filter((i) => i.code).map((i) => [i.code!, i]));
  const paviaBalByItem = new Map<string, number>();
  for (const b of balances) {
    if (!isPaviaPlantSite(b.site_name || b.site_key)) continue;
    paviaBalByItem.set(b.item_id, (paviaBalByItem.get(b.item_id) ?? 0) + Number(b.balance ?? 0));
  }

  const windowDays = Math.max(
    1,
    summary.compliance.loggedDays ||
      summary.days.filter(
        (d) =>
          d.pacKg > 0 ||
          d.polymerKg > 0 ||
          d.chlorineReagentPcs > 0 ||
          d.newBagFilters > 0 ||
          d.washedBagFilters > 0 ||
          d.washedReturnedBagFilters > 0,
      ).length ||
      1,
  );

  const burnTotals: Record<string, number> = {
    PAC: summary.totals.pacKg,
    POLYMER_CATIONIC: summary.totals.polymerKg,
    CHLORINE_GRAN: summary.totals.chlorineGranKg,
    [CHLORINE_REAGENT_ITEM_CODE]: summary.totals.chlorineReagentPcs,
    BAG_FILTER_5UM: summary.totals.newBagFilters,
    BAG_FILTER_5UM_WASHED: summary.totals.washedBagFilters,
  };

  const hasWashedSkuOrActivity =
    itemByCode.has('BAG_FILTER_5UM_WASHED') ||
    summary.totals.washedBagFilters > 0 ||
    summary.totals.washedReturnedBagFilters > 0;
  const hasReagentSkuOrActivity =
    itemByCode.has(CHLORINE_REAGENT_ITEM_CODE) || summary.totals.chlorineReagentPcs > 0;

  return PAVIA_RUNWAY_CODES.filter((spec) => {
    if (spec.code === 'BAG_FILTER_5UM_WASHED') return hasWashedSkuOrActivity;
    if (spec.code === CHLORINE_REAGENT_ITEM_CODE) return hasReagentSkuOrActivity;
    return true;
  }).map((spec) => {
    const item = itemByCode.get(spec.code);
    const currentBalance = item ? round3(paviaBalByItem.get(item.id) ?? 0) : 0;
    const lowThreshold = Number(item?.low_stock_threshold ?? 0);
    const avgDailyBurn = round3((burnTotals[spec.code] ?? 0) / windowDays);
    const daysRemaining = avgDailyBurn > 0 ? Math.max(0, Math.round((currentBalance / avgDailyBurn) * 10) / 10) : null;

    let status: PaviaStockRunwayItem['status'] = 'ok';
    if (currentBalance <= 0) status = 'out';
    else if ((daysRemaining !== null && daysRemaining <= 3) || (lowThreshold > 0 && currentBalance <= lowThreshold * 0.5)) {
      status = 'critical';
    } else if ((daysRemaining !== null && daysRemaining <= 7) || (lowThreshold > 0 && currentBalance <= lowThreshold)) {
      status = 'low';
    }

    return {
      code: spec.code,
      label: spec.label,
      unit: item?.unit ?? spec.defaultUnit,
      currentBalance,
      lowThreshold,
      avgDailyBurn,
      daysRemaining,
      status,
    };
  });
}

/**
 * Evaluates operational, water quality, energy, and stock runway anomalies using `pavia_plant_config`.
 * Intentionally emits zero ₱ cost numbers so alerts are safe for both operators and supervisors.
 */
export function evaluatePaviaPlantAlerts(params: {
  summary: PaviaPlantSummary;
  config?: Partial<PaviaPlantConfigRow> | null;
  stockRunway?: readonly PaviaStockRunwayItem[];
  nowManilaHHMM?: string;
  today: string;
}): PaviaPlantAlert[] {
  const { summary, stockRunway = [], nowManilaHHMM, today } = params;
  const cfg: PaviaPlantConfigRow = { ...DEFAULT_PAVIA_PLANT_CONFIG, ...(params.config ?? {}) };
  const alerts: PaviaPlantAlert[] = [];

  if (!summary.compliance.todayLogged && summary.toDate >= today) {
    const cutoff = (cfg.target_reading_time || '08:00').slice(0, 5);
    const pastCutoff = Boolean(nowManilaHHMM && nowManilaHHMM > cutoff);
    alerts.push({
      id: 'reading-due',
      tone: pastCutoff ? 'warn' : 'info',
      title: pastCutoff ? `Daily meter reading overdue (cutoff ${cutoff})` : `Daily meter reading due (${today})`,
      detail: 'Log today’s Power, Intake Raw, Pre-MMF, Distribution & Free Water meter readings.',
    });
  }

  const latestBaselineDay = [...summary.days].reverse().find((d) => d.hasBaseline);
  if (latestBaselineDay) {
    if (latestBaselineDay.recoveryPct !== null && latestBaselineDay.recoveryPct < cfg.min_recovery_pct) {
      alerts.push({
        id: 'low-recovery',
        tone: 'warn',
        title: `Plant recovery ${latestBaselineDay.recoveryPct.toFixed(1)}% (< ${cfg.min_recovery_pct}%)`,
        detail: `On ${latestBaselineDay.date}, Delivered (${latestBaselineDay.totalDeliveredM3?.toFixed(1)} m³) vs Intake (${latestBaselineDay.intakeRawM3?.toFixed(1)} m³) dipped below target.`,
      });
    }

    if (
      latestBaselineDay.clarifierSettlingLossM3 !== null &&
      latestBaselineDay.intakeRawM3 &&
      latestBaselineDay.intakeRawM3 > 0
    ) {
      const lossPct = (latestBaselineDay.clarifierSettlingLossM3 / latestBaselineDay.intakeRawM3) * 100;
      if (lossPct > cfg.max_clarifier_loss_pct) {
        alerts.push({
          id: 'clarifier-loss',
          tone: 'warn',
          title: `High Clarifier/Settling loss (${lossPct.toFixed(1)}% on ${latestBaselineDay.date})`,
          detail: `${latestBaselineDay.clarifierSettlingLossM3.toFixed(1)} m³ lost between Intake and Pre-MMF — check Clarifier 1/2 drain valves.`,
        });
      }
    }

    if (
      latestBaselineDay.specificEnergyDistKwhPerM3 !== null &&
      latestBaselineDay.specificEnergyDistKwhPerM3 > cfg.max_specific_energy_kwh_m3
    ) {
      alerts.push({
        id: 'high-specific-energy',
        tone: 'warn',
        title: `Elevated specific energy (${latestBaselineDay.specificEnergyDistKwhPerM3.toFixed(2)} kWh/m³)`,
        detail: `Exceeded ${cfg.max_specific_energy_kwh_m3.toFixed(2)} kWh/m³ on ${latestBaselineDay.date}. Inspect pump throttling or fouled MMF/BF beds.`,
      });
    }

    if (
      latestBaselineDay.pacDoseMgL !== null &&
      latestBaselineDay.pacDoseMgL > cfg.max_pac_dose_mg_l &&
      (latestBaselineDay.rawTurbidityNtu === null || latestBaselineDay.rawTurbidityNtu < 20)
    ) {
      alerts.push({
        id: 'pac-overdose',
        tone: 'warn',
        title: `High PAC dose (${latestBaselineDay.pacDoseMgL.toFixed(1)} mg/L on ${latestBaselineDay.date})`,
        detail: `PAC dosing exceeded ${cfg.max_pac_dose_mg_l} mg/L threshold; verify jar test / flocculant feed setting.`,
      });
    }
  }

  const latestTurbDay = [...summary.days].reverse().find((d) => d.productTurbidityNtu !== null);
  const latestTdsDay = [...summary.days].reverse().find((d) => d.productTdsPpm !== null);
  const wqAlerts = evaluateWaterQualityComplianceAlerts({
    isPavia: true,
    latestTurbidity:
      latestTurbDay?.productTurbidityNtu !== null && latestTurbDay?.productTurbidityNtu !== undefined
        ? { date: latestTurbDay.date, value: latestTurbDay.productTurbidityNtu }
        : null,
    latestTds:
      latestTdsDay?.productTdsPpm !== null && latestTdsDay?.productTdsPpm !== undefined
        ? { date: latestTdsDay.date, value: latestTdsDay.productTdsPpm }
        : null,
    paviaTargetTurbidityNtu: cfg.max_product_turbidity_ntu,
  });
  for (const wqa of wqAlerts) {
    alerts.push({
      id: wqa.id,
      tone: wqa.tone,
      title: wqa.title,
      detail: wqa.detail,
    });
  }

  // One alert per severity instead of one per item, so a phone does not open on a wall of near-identical rows.
  const outItems: PaviaStockRunwayItem[] = [];
  const lowItems: PaviaStockRunwayItem[] = [];
  for (const item of stockRunway) {
    if (item.code === 'BAG_FILTER_5UM_WASHED') {
      if (summary.totals.washedBagFilters > 0 && (item.status === 'out' || item.status === 'critical')) {
        alerts.push({
          id: `stock-${item.code}`,
          tone: 'warn',
          title: `${item.label} ${item.status === 'out' ? 'out of stock' : `low (${item.daysRemaining ?? '<3'} days left)`}`,
          detail: `Pavia Plant washed 5 µm balance: ${item.currentBalance} ${item.unit}. Wash dirty filters to replenish ready stock.`,
        });
      }
      continue;
    }
    if (item.status === 'out') outItems.push(item);
    else if (item.status === 'critical') lowItems.push(item);
  }
  const balanceText = (items: readonly PaviaStockRunwayItem[]) =>
    items.map((i) => `${i.label} ${i.currentBalance} ${i.unit}`).join(' · ');
  if (outItems.length > 0) {
    alerts.push({
      id: 'stock-out',
      tone: 'danger',
      title: `Out of stock (${outItems.length}): ${outItems.map((i) => i.label).join(', ')}`,
      detail: `Pavia Plant balances: ${balanceText(outItems)}. Schedule delivery soon.`,
    });
  }
  if (lowItems.length > 0) {
    alerts.push({
      id: 'stock-low',
      tone: 'warn',
      title: `Running low (${lowItems.length}): ${lowItems.map((i) => `${i.label} (${i.daysRemaining ?? '<3'} days left)`).join(', ')}`,
      detail: `Pavia Plant balances: ${balanceText(lowItems)}. Schedule delivery soon.`,
    });
  }

  return alerts;
}

/**
 * Computes PFD train health across MMF 1-4, BF1-BF12 housings, Clarifiers 1-2,
 * Product Tanks 1-4, and Booster/Spare alternation.
 */
export function buildPaviaAssetHealth(params: {
  readings: readonly PaviaDailyReadingRow[];
  activities: readonly PaviaPlantActivityRow[];
  today: string;
}): PaviaAssetHealth {
  const { readings, activities, today } = params;
  const paviaActs = activities
    .filter((a) => !a.is_sample && a.status !== 'draft' && a.status !== 'flagged' && (isPaviaPlantSite(a.site_or_well) || isDesludgingSite(a.site_or_well)))
    .slice()
    .sort((a, b) => a.activity_date.localeCompare(b.activity_date) || (a.completed_at ?? '').localeCompare(b.completed_at ?? ''));

  const backwashedUnits = (d: Record<string, unknown>) => parseBackwashUnits(resolveRawBackwashUnits(d.filterUnits, d.filterUnit));
  const mmfUnits: PaviaMmfUnitHealth[] = PAVIA_MMF_UNITS.map((unitName) => {
    const matching = paviaActs.filter((a) => {
      if (a.activity_type !== 'backwash') return false;
      return backwashIncludesUnit(resolveRawBackwashUnits(a.details?.filterUnits, a.details?.filterUnit), unitName);
    });
    const latest = matching[matching.length - 1] ?? null;
    const ld = latest?.details ?? {};
    const pIn = optNonNegNum(ld.backwashPressureInPsi);
    const pOut = optNonNegNum(ld.backwashPressureOutPsi);
    // A run covering several MMFs is split evenly, so one log never counts its full volume against each unit.
    const totalBw = matching.reduce((sum, a) => {
      const volume = extractBackwashWaterLoss(a.details ?? {}, a.started_at, a.completed_at).volumeM3 ?? 0;
      const share = backwashedUnits(a.details ?? {}).filter((u) => (PAVIA_MMF_UNITS as readonly string[]).includes(u)).length;
      return sum + volume / Math.max(1, share);
    }, 0);
    return {
      unitName,
      runs: matching.length,
      totalBackwashM3: round3(totalBw),
      lastBackwashDate: latest?.activity_date ?? null,
      daysSinceBackwash: latest ? isoDayDiff(latest.activity_date, today) : null,
      latestDeltaPsi: pIn !== null && pOut !== null ? round2(pIn - pOut) : null,
      latestEndTurbidityNtu: optNonNegNum(ld.productTurbidityEndNtu),
      latestClarity: typeof ld.waterClarity === 'string' ? ld.waterClarity : null,
    };
  });

  const groupForHousing = (h: string): PaviaBfHousingHealth['mmfGroup'] => {
    if (h === 'BF1' || h === 'BF2' || h === 'BF3') return 'MMF 1';
    if (h === 'BF4' || h === 'BF5' || h === 'BF6') return 'MMF 2';
    if (h === 'BF7' || h === 'BF8' || h === 'BF9') return 'MMF 3';
    return 'MMF 4';
  };

  const bfActs = paviaActs.filter(a => {
    if (a.activity_type !== BAG_FILTER_ACTIVITY_TYPE) return false;
    const counts = extractBagFilterCounts(a.details ?? {});
    return counts.newCount + counts.washedCount > 0;
  });
  const bfHousings: PaviaBfHousingHealth[] = PAVIA_BAG_FILTER_HOUSINGS.map((housing) => {
    const matching = bfActs.filter((a) => extractBagFilterCounts(a.details ?? {}).housings.includes(housing));
    const latest = matching[matching.length - 1] ?? null;
    let lastMode: PaviaBfHousingHealth['lastMode'] = 'unlogged';
    if (latest) {
      const counts = extractBagFilterCounts(latest.details ?? {});
      if (counts.newCount > 0 && counts.washedCount > 0) lastMode = 'mixed';
      else if (counts.newCount > 0) lastMode = 'new';
      else if (counts.washedCount > 0) lastMode = 'washed';
    }
    return {
      housing,
      mmfGroup: groupForHousing(housing),
      lastChangedDate: latest?.activity_date ?? null,
      daysSinceChange: latest ? isoDayDiff(latest.activity_date, today) : null,
      lastMode,
      swapCount: matching.length,
    };
  });

  let floc1Runs = 0;
  let floc2Runs = 0;
  let floc3Runs = 0;
  let clarifier1Runs = 0;
  let clarifier2Runs = 0;
  let desludgeWaterLossM3 = 0;
  const c1ActivityDates = new Set<string>();
  const c2ActivityDates = new Set<string>();

  for (const a of paviaActs) {
    if (a.activity_type !== DESLUDGING_ACTIVITY_TYPE) continue;
    const summary = extractDesludgingSummary(a.details ?? {}, a.site_or_well);
    if (summary.waterLossM3 !== null) {
      desludgeWaterLossM3 += summary.waterLossM3;
    }
    for (const unit of summary.units) {
      if (unit === 'Pavia Plant Floc Tank 1') floc1Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Floc Tank 2') floc2Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Floc Tank 3') floc3Runs += summary.runsPerUnit;
      else if (unit === 'Pavia Plant Clarifier 1') {
        clarifier1Runs += summary.runsPerUnit;
        c1ActivityDates.add(a.activity_date);
      } else if (unit === 'Pavia Plant Clarifier 2') {
        clarifier2Runs += summary.runsPerUnit;
        c2ActivityDates.add(a.activity_date);
      }
    }
  }

  let latestTankLevels: PaviaProductTankLevels | null = null;
  let latestTankDate: string | null = null;
  const preMmfPumpCounts = { main: 0, spare: 0, both: 0, latest: null as PumpDutyMode };
  const distPumpCounts = { main: 0, spare: 0, both: 0, latest: null as PumpDutyMode };

  const sortedReadings = readings.slice().sort((a, b) => a.reading_date.localeCompare(b.reading_date));
  for (const r of sortedReadings) {
    if (r.clarifier_desludging) {
      if (!c1ActivityDates.has(r.reading_date)) {
        clarifier1Runs += nonNegNum(r.clarifier_desludging.clarifier1Runs);
      }
      if (!c2ActivityDates.has(r.reading_date)) {
        clarifier2Runs += nonNegNum(r.clarifier_desludging.clarifier2Runs);
      }
    }
    const tl = r.product_tank_levels;
    if (
      tl &&
      (tl.tank1Pct != null || tl.tank2Pct != null || tl.tank3Pct != null || tl.tank4Pct != null)
    ) {
      latestTankLevels = tl;
      latestTankDate = r.reading_date;
    }
    const pre = r.active_pumps?.preMmfBooster;
    if (pre === 'main' || pre === 'spare' || pre === 'both') {
      preMmfPumpCounts[pre] += 1;
      preMmfPumpCounts.latest = pre;
    }
    const dist = r.active_pumps?.distBooster;
    if (dist === 'main' || dist === 'spare' || dist === 'both') {
      distPumpCounts[dist] += 1;
      distPumpCounts.latest = dist;
    }
  }

  return {
    mmfUnits,
    bfHousings,
    floc1Runs,
    floc2Runs,
    floc3Runs,
    clarifier1Runs,
    clarifier2Runs,
    desludgeWaterLossM3: round3(desludgeWaterLossM3),
    latestTankLevels,
    latestTankDate,
    preMmfPumpCounts,
    distPumpCounts,
  };
}
