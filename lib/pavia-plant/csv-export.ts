import { csvEscape } from '../csv.ts';
import { getActiveCustomMeters, resolvePaviaMeterLabel } from './meters-and-rates.ts';
import type { PaviaPlantConfigRow, PaviaPlantSummary } from './types.ts';

export function formatPhp(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `₱${amount.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function buildPaviaPlantCsv(
  summary: PaviaPlantSummary,
  opts: { includeCosts: boolean; config?: Partial<PaviaPlantConfigRow> | null },
): string {
  const cfg = opts.config ?? null;
  const activeCustom = getActiveCustomMeters(cfg);
  const baseHeaders = [
    'Date',
    `${resolvePaviaMeterLabel(cfg, 'power_meter_kwh', { short: true })} (kWh)`,
    'Genset Diesel (L)',
    `${resolvePaviaMeterLabel(cfg, 'intake_raw_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'pre_mmf_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'post_bf_product_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'belcy_commercial_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'distribution_m3', { short: true })} (m3)`,
    `${resolvePaviaMeterLabel(cfg, 'free_water_m3', { short: true })} (m3)`,
    ...activeCustom.map((cm) => `${cm.name} (${cm.unit === 'm³' ? 'm3' : cm.unit})`),
    'Total Delivered (m3)',
    'Backwash (m3)',
    'Clarifier Loss (m3)',
    'Recovery (%)',
    'Raw Turb (NTU)',
    'Prod Turb (NTU)',
    'Raw TDS (ppm)',
    'Prod TDS (ppm)',
    'PAC (kg)',
    'Polymer (kg)',
    'Chlorine Gran (kg)',
    'Chlorine Liq (L)',
    'Cl2 DPD Reagents (pcs)',
    'New Bag Filters (pcs)',
    'Washed Bag Filters (pcs)',
    'Washed Filters Restocked (pcs)',
    'Specific Energy (kWh/m3 Dist)',
  ];
  const costHeaders = opts.includeCosts
    ? [
        'Power Cost (PHP)',
        'Genset Diesel Cost (PHP)',
        'Cl2 DPD Reagents Cost (PHP)',
        'Chem Cost (PHP)',
        'Production Cost Chem+Energy (PHP)',
        'New Bag Filters Cost (PHP)',
        'All-In Cost (PHP)',
        'Unit Cost Dist (PHP/m3)',
        'Unit Cost Total Delivered (PHP/m3)',
      ]
    : [];

  const rows: string[][] = [[...baseHeaders, ...costHeaders]];
  const fmt = (n: number | null | undefined, dec = 2) => (n === null || n === undefined ? '' : n.toFixed(dec));

  for (const day of summary.days) {
    const baseRow = [
      day.date,
      fmt(day.powerKwh, 2),
      day.gensetDieselL.toFixed(2),
      fmt(day.intakeRawM3, 2),
      fmt(day.preMmfM3, 2),
      fmt(day.postBfProductM3, 2),
      fmt(day.belcyCommercialM3, 2),
      fmt(day.distributionM3, 2),
      fmt(day.freeWaterM3, 2),
      ...activeCustom.map((cm) => fmt(day.customMeterDeltas[cm.key], 2)),
      fmt(day.totalDeliveredM3, 2),
      day.backwashM3.toFixed(2),
      fmt(day.clarifierSettlingLossM3, 2),
      fmt(day.recoveryPct, 1),
      fmt(day.rawTurbidityNtu, 2),
      fmt(day.productTurbidityNtu, 2),
      fmt(day.rawTdsPpm, 0),
      fmt(day.productTdsPpm, 0),
      day.pacKg.toFixed(2),
      day.polymerKg.toFixed(2),
      day.chlorineGranKg.toFixed(2),
      day.chlorineLiqL.toFixed(2),
      String(day.chlorineReagentPcs),
      String(day.newBagFilters),
      String(day.washedBagFilters),
      String(day.washedReturnedBagFilters),
      fmt(day.specificEnergyDistKwhPerM3, 3),
    ];
    const costRow = opts.includeCosts
      ? [
          fmt(day.powerCostPhp, 2),
          day.gensetDieselCostPhp.toFixed(2),
          day.chlorineReagentCostPhp.toFixed(2),
          day.totalChemCostPhp.toFixed(2),
          fmt(day.productionCostPhp, 2),
          day.newBagFilterCostPhp.toFixed(2),
          fmt(day.allInCostPhp, 2),
          fmt(day.costPerDistM3, 2),
          fmt(day.costPerDeliveredM3, 2),
        ]
      : [];
    rows.push([...baseRow, ...costRow]);
  }

  return rows.map((cols) => cols.map(csvEscape).join(',')).join('\n');
}
