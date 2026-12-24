import { sharedReading, sharedSummary } from '../meter-registry.ts';
import {
  createDetailReaders,
  formatFuelDistributions,
  withUnit,
  type ActivityFieldSpec,
  type ActivityPlugin,
} from './types.ts';
import {
  buildFuelActivityPayload,
  computeTotalDistributedLiters,
  hydrateFuelActivitiesDetails,
} from '../fuel-activities.ts';
import {
  parseOptionalVfdFreqHz,
  validatePumpVfdFrequencies,
} from '../pump-vfd.ts';
import {
  buildGensetMonitoringPayload, checkFuelLevels,
  evaluateGensetHealth,
  formatGensetRunModeShort,
  hasGensetChecklistDetails,
  hydrateGensetMonitoringDetails,
} from '../genset-monitoring.ts';
import {
  parseReagentSachets,
  validateChlorineResidualWithReagent,
} from '../chlorine-reagent.ts';
import {
  buildFilterPressureEntries,
  flowLpsFromFillSeconds,
  formatFilterPressure,
  formatMeterReading,
  readFilterPressureEntries,
  validatePumpHouseReadings,
} from '../pump-house-readings.ts';
import {
  parseOptionalWaterQualityNum,
  validateWaterQualityReadings,
} from '../water-quality.ts';

const PUMP_MONITORING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'pressurePsi', label: 'Pressure (PSI)', format: withUnit('PSI') },
  { key: 'flowLps', label: 'Flow (LPS)', format: withUnit('LPS') },
  { key: 'fillSecondsPer100L', label: 'Time to fill 100 L (s)', format: withUnit('s') },
  { key: 'totalizerReading', label: 'Cumulative meter reading', format: (v,d) => d.wellSourceId ? String(v) : withUnit('m³')(v) },
  { key: 'meterResetNote', label: 'Meter reset or replacement' },
  { key: 'unusualReadingNote', label: 'Unusual reading reason' },
  { key: 'meterMultiplier', label: 'Meter Multiplier (×)' },
  { key: 'bagFilterInPsi', label: 'Bag Filter In (PSI)', format: withUnit('PSI') },
  { key: 'chlorineReagentSachets', label: 'Cl₂ DPD Reagents Used (pcs)', format: withUnit('pcs') },
  { key: 'chlorineResidual', label: 'Chlorine Res. (mg/L)', format: withUnit('mg/L') },
  { key: 'rawTurbidityNtu', label: 'Raw Turbidity (NTU)', format: withUnit('NTU') },
  { key: 'productTurbidityNtu', label: 'Product Turbidity (NTU)', format: withUnit('NTU') },
  { key: 'turbidityNtu', label: 'Turbidity (NTU)', format: withUnit('NTU') },
  { key: 'rawTdsPpm', label: 'Raw TDS (ppm)', format: withUnit('ppm') },
  { key: 'productTdsPpm', label: 'Product TDS (ppm)', format: withUnit('ppm') },
  { key: 'tdsPpm', label: 'TDS (ppm)', format: withUnit('ppm') },
  { key: 'vfdSetFreqHz', label: 'Controller Set Freq. (Hz)', format: withUnit('Hz') },
  { key: 'vfdRawPumpFreqHz', label: 'Raw Pump Set Freq. (Hz)', format: withUnit('Hz') },
  { key: 'vfdBoosterClarifierMmfFreqHz', label: 'Booster Clarifier→MMF Set Freq. (Hz)', format: withUnit('Hz') },
  { key: 'vfdDistributionPumpFreqHz', label: 'Distribution Pump Set Freq. (Hz)', format: withUnit('Hz') },
];

const GENSET_LEGACY_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'gensetCause', label: 'Run Cause' },
  { key: 'runningHours', label: 'Hour Meter (hrs)', format: withUnit('hrs') },
  { key: 'gensetFuelUnit', label: 'Fuel level unit' },
  { key: 'gensetInitialFuel', label: 'Initial Fuel (L / %)' },
  { key: 'gensetFinalFuel', label: 'Final Fuel (L / %)' },
];

const GENSET_FUEL_REFILL_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'fuelType', label: 'Fuel Type' },
  { key: 'fuelSource', label: 'Fuel Source' },
  { key: 'litersAdded', label: 'Liters Refilled (L)', format: withUnit('L') },
  { key: 'fuelBefore', label: 'Fuel Level Before (L / %)' },
  { key: 'fuelAfter', label: 'Fuel Level After (L / %)' },
  { key: 'hourMeterReading', label: 'Hour Meter Reading (hrs)', format: withUnit('hrs') },
];

const GENSET_FUEL_PURCHASE_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'fuelType', label: 'Fuel Type' },
  { key: 'litersPurchased', label: 'Liters Purchased (L)', format: withUnit('L') },
  { key: 'containerDescription', label: 'Containers / Drums' },
  { key: 'supplierStation', label: 'Gas Station / Supplier' },
  { key: 'receiptNumber', label: 'Receipt / PO / Slip #' },
  { key: 'totalCostPhp', label: 'Total Amount (Php)', format: withUnit('Php', 'prefix') },
];

const GENSET_FUEL_DISTRIBUTION_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'fuelType', label: 'Fuel Type' },
  { key: 'vehicleType', label: 'Transport Vehicle' },
  { key: 'plateNumber', label: 'Plate #' },
  { key: 'driverName', label: 'Driver / Personnel' },
  { key: 'containerDescription', label: 'Batch / Drum Note' },
  { key: 'totalDistributedLiters', label: 'Total Distributed (L)', format: withUnit('L') },
  { key: 'fuelDistributions', label: 'Area / Genset Drops', format: formatFuelDistributions },
];

export const PLANT_PUMP_AND_GENSET_PLUGINS: readonly ActivityPlugin[] = [
  {
    id: 'pump_monitoring',
    label: 'Pump House Monitoring',
    shortLabel: 'Pump Mon',
    category: 'plant',
    color: '#0369a1',
    formColumn: { column_id: 'ps_mon', others_specify: '' },
    skipDefaultAccountTelemetry: true,
    validate: (ctx) =>
      validateChlorineResidualWithReagent({
        chlorineResidual: ctx.details.chlorineResidual,
        reagentSachets: ctx.details.chlorineReagentSachets,
        readingLabel: 'Chlorine Res. (mg/L / ppm)',
      }) ??
      validateWaterQualityReadings(ctx.details) ??
      validatePumpVfdFrequencies(ctx.details) ??
      validatePumpHouseReadings({
        site: ctx.siteOrWell,
        filterPressures: ctx.details.filterPressures,
        bagFilterInPsi: ctx.details.bagFilterInPsi,
        fillSecondsPer100L: ctx.details.fillSecondsPer100L,
        meterMultiplier: ctx.details.meterMultiplier,
      }),
    buildDetails: (f) => {
      const vfdSetFreqHz = parseOptionalVfdFreqHz(f.vfdSetFreqHz);
      const vfdRawPumpFreqHz = parseOptionalVfdFreqHz(f.vfdRawPumpFreqHz);
      const vfdBoosterClarifierMmfFreqHz = parseOptionalVfdFreqHz(f.vfdBoosterClarifierMmfFreqHz);
      const vfdDistributionPumpFreqHz = parseOptionalVfdFreqHz(f.vfdDistributionPumpFreqHz);
      const sachets = parseReagentSachets(f.chlorineReagentSachets);
      const validSachets = sachets !== null && Number.isFinite(sachets) && sachets > 0 ? sachets : null;
      const turb = parseOptionalWaterQualityNum(f.turbidityNtu);
      const tds = parseOptionalWaterQualityNum(f.tdsPpm);
      const rawTurb = parseOptionalWaterQualityNum(f.rawTurbidityNtu);
      const prodTurb = parseOptionalWaterQualityNum(f.productTurbidityNtu);
      const rawTds = parseOptionalWaterQualityNum(f.rawTdsPpm);
      const prodTds = parseOptionalWaterQualityNum(f.productTdsPpm);
      const fillSeconds = f.fillSecondsPer100L.trim() ? Number(f.fillSecondsPer100L) : null;
      const computedFlow = flowLpsFromFillSeconds(f.fillSecondsPer100L);
      const multiplier = f.meterMultiplier.trim() ? Number(f.meterMultiplier) : null;
      const bagIn = f.bagFilterInPsi.trim() ? Number(f.bagFilterInPsi) : null;
      const filterPressures = buildFilterPressureEntries(f.filterPressures, Object.keys(f.filterPressures ?? {}));
      return {
        pressurePsi: f.pressurePsi ? Number(f.pressurePsi) : null,
        // A flow worked out from the fill time wins; an older log keeps its typed LPS value.
        flowLps: computedFlow ?? (f.flowLps ? Number(f.flowLps) : null),
        ...(f.totalizerReading && f.wellSourceId ? { wellSourceId: f.wellSourceId } : {}),
        ...(f.totalizerReading && f.meterResetNote?.trim() ? { meterResetNote: f.meterResetNote.trim() } : {}),
        ...(f.totalizerReading && f.unusualReadingNote?.trim() ? { unusualReadingNote: f.unusualReadingNote.trim() } : {}),
        ...sharedReading(f),
        totalizerReading: f.totalizerReading ? Number(f.totalizerReading) : null,
        ...(fillSeconds !== null && Number.isFinite(fillSeconds) ? { fillSecondsPer100L: fillSeconds } : {}),
        ...(multiplier !== null && Number.isFinite(multiplier) && multiplier !== 1 ? { meterMultiplier: multiplier } : {}),
        ...(bagIn !== null && Number.isFinite(bagIn) ? { bagFilterInPsi: bagIn } : {}),
        ...(filterPressures.length > 0 ? { filterPressures } : {}),
        chlorineResidual: f.chlorineResidual ? Number(f.chlorineResidual) : null,
        ...(validSachets !== null ? { chlorineReagentSachets: validSachets } : {}),
        ...(turb !== null && Number.isFinite(turb) ? { turbidityNtu: turb } : {}),
        ...(tds !== null && Number.isFinite(tds) ? { tdsPpm: tds } : {}),
        ...(rawTurb !== null && Number.isFinite(rawTurb) ? { rawTurbidityNtu: rawTurb } : {}),
        ...(prodTurb !== null && Number.isFinite(prodTurb) ? { productTurbidityNtu: prodTurb } : {}),
        ...(rawTds !== null && Number.isFinite(rawTds) ? { rawTdsPpm: rawTds } : {}),
        ...(prodTds !== null && Number.isFinite(prodTds) ? { productTdsPpm: prodTds } : {}),
        ...(vfdSetFreqHz !== null && !Number.isNaN(vfdSetFreqHz) ? { vfdSetFreqHz } : {}),
        ...(vfdRawPumpFreqHz !== null && !Number.isNaN(vfdRawPumpFreqHz) ? { vfdRawPumpFreqHz } : {}),
        ...(vfdBoosterClarifierMmfFreqHz !== null && !Number.isNaN(vfdBoosterClarifierMmfFreqHz)
          ? { vfdBoosterClarifierMmfFreqHz }
          : {}),
        ...(vfdDistributionPumpFreqHz !== null && !Number.isNaN(vfdDistributionPumpFreqHz)
          ? { vfdDistributionPumpFreqHz }
          : {}),
      };
    },
    formatTelemetry: (act) => {
      const { prim } = createDetailReaders(act.details ?? {});
      const parts = sharedSummary(act.details ?? {});
      if (prim('pressurePsi') !== null) parts.push(`${prim('pressurePsi')} PSI`);
      for (const entry of readFilterPressureEntries(act.details?.filterPressures)) {
        parts.push(formatFilterPressure(entry));
      }
      if (prim('bagFilterInPsi') !== null) parts.push(`Bag filter in: ${prim('bagFilterInPsi')} PSI`);
      if (prim('flowLps') !== null) parts.push(`${prim('flowLps')} LPS`);
      const meter = formatMeterReading(act.details?.totalizerReading, act.details?.meterMultiplier);
      if (meter) parts.push(meter);
      if (prim('chlorineResidual') !== null) parts.push(`Cl₂: ${prim('chlorineResidual')} mg/L`);
      const sachets = parseReagentSachets(act.details?.chlorineReagentSachets);
      if (sachets !== null && Number.isFinite(sachets) && sachets > 0) parts.push(`DPD: ${sachets} pcs`);
      const rawTurb = prim('rawTurbidityNtu');
      const prodTurb = prim('productTurbidityNtu');
      if (rawTurb !== null || prodTurb !== null) {
        parts.push(`Turb: Raw ${rawTurb ?? '—'} / Prod ${prodTurb ?? '—'} NTU`);
      } else if (prim('turbidityNtu') !== null) {
        parts.push(`Turb: ${prim('turbidityNtu')} NTU`);
      }
      const rawTds = prim('rawTdsPpm');
      const prodTds = prim('productTdsPpm');
      if (rawTds !== null || prodTds !== null) {
        parts.push(`TDS: Raw ${rawTds ?? '—'} / Prod ${prodTds ?? '—'} ppm`);
      } else if (prim('tdsPpm') !== null) {
        parts.push(`TDS: ${prim('tdsPpm')} ppm`);
      }
      if (prim('vfdSetFreqHz') !== null) parts.push(`VFD: ${prim('vfdSetFreqHz')} Hz`);
      if (prim('vfdRawPumpFreqHz') !== null) parts.push(`Raw VFD: ${prim('vfdRawPumpFreqHz')} Hz`);
      if (prim('vfdBoosterClarifierMmfFreqHz') !== null) {
        parts.push(`Booster→MMF VFD: ${prim('vfdBoosterClarifierMmfFreqHz')} Hz`);
      }
      if (prim('vfdDistributionPumpFreqHz') !== null) {
        parts.push(`Dist. VFD: ${prim('vfdDistributionPumpFreqHz')} Hz`);
      }
      return parts;
    },
    parameterSpecs: PUMP_MONITORING_SPECS,
    parameterConfig: {skipKeys:new Set(['wellSourceId'])},
  },
  {
    id: 'genset_monitoring',
    validate: ({details}) => checkFuelLevels(details.gensetInitialFuel,details.gensetFinalFuel,details.genset),
    label: 'Genset Monitoring',
    shortLabel: 'Genset',
    category: 'plant',
    color: '#b45309',
    formColumn: { column_id: null, others_specify: 'GENSET' },
    skipDefaultAccountTelemetry: true,
    buildDetails: (f) =>
      buildGensetMonitoringPayload(
        {
          gensetInitialFuel: f.gensetInitialFuel,
          gensetFinalFuel: f.gensetFinalFuel,
          runningHours: f.runningHours,
          gensetCause: f.gensetCause,
        },
        f.genset,
      ),
    formatTelemetry: (act) => {
      const d = act.details ?? {};
      const { str, prim } = createDetailReaders(d);
      const initFuel = prim('gensetInitialFuel');
      const finalFuel = prim('gensetFinalFuel');
      const runH = prim('runningHours');
      const parts: string[] = [];
      if (!hasGensetChecklistDetails(d)) {
        if (initFuel !== null || finalFuel !== null) {
          parts.push(`Fuel: ${initFuel ?? '—'} → ${finalFuel ?? '—'}` + (d.gensetFuelUnit ? ' ' + d.gensetFuelUnit : ''));
        }
        if (runH !== null) parts.push(`Run: ${runH}h`);
        if (str('gensetCause')) parts.push(`Cause: ${str('gensetCause')}`);
      } else {
        const g = hydrateGensetMonitoringDetails(d);
        const health = evaluateGensetHealth(g);
        const durText = g.runMode !== 'skipped_ran_outage' && g.runDurationMin ? ` (${g.runDurationMin}m)` : '';
        parts.push(`${g.unitFuelType} · ${formatGensetRunModeShort(g.runMode)}${durText}`);
        if (initFuel !== null || finalFuel !== null) {
          parts.push(`Fuel: ${initFuel ?? '—'} → ${finalFuel ?? '—'}` + (d.gensetFuelUnit ? ' ' + d.gensetFuelUnit : ''));
        }
        if (runH !== null) parts.push(`Hr: ${runH}h`);
        parts.push(`Oil: ${g.oilLevel}`);
        if (g.batteryVoltageV) {
          parts.push(`Bat: ${g.batteryVoltageV}V (${g.batteryStatus})`);
        } else if (g.batteryStatus !== 'Good / Strong Crank') {
          parts.push(`Bat: ${g.batteryStatus}`);
        }
        if (health.findings.length > 0) {
          parts.push(`${health.verdict === 'CRITICAL' ? 'CRITICAL' : 'Attention'}: ${health.findings.join(', ')}`);
        } else {
          parts.push('Standby: Ready');
        }
      }
      return parts;
    },
    parameterSpecs: GENSET_LEGACY_SPECS,
  },
  {
    id: 'genset_fuel_refill',
    label: 'Genset Fuel Refilling',
    shortLabel: 'Genset Refill',
    category: 'plant',
    color: '#d97706',
    formColumn: { column_id: null, others_specify: 'GENSET REFILL' },
    buildDetails: (f) =>
      buildFuelActivityPayload('genset_fuel_refill', f.fuel, {
        vehicleType: f.vehicleType,
        plateNumber: f.plateNumber,
        driverName: f.driverName,
      }),
    formatTelemetry: (act) => {
      const f = hydrateFuelActivitiesDetails(act.details ?? {});
      const parts: string[] = [];
      if (f.litersAmount) parts.push(`Refilled: +${f.litersAmount} L ${f.fuelType}`);
      if (f.fuelBefore || f.fuelAfter) parts.push(`Level: ${f.fuelBefore || '—'} → ${f.fuelAfter || '—'}`);
      if (f.fuelSource) parts.push(`Source: ${f.fuelSource}`);
      if (f.hourMeterReading) parts.push(`Hour Meter: ${f.hourMeterReading}h`);
      return parts;
    },
    parameterSpecs: GENSET_FUEL_REFILL_SPECS,
  },
  {
    id: 'genset_fuel_purchase',
    label: 'Genset Fuel Purchase',
    shortLabel: 'Fuel Purchase',
    category: 'plant',
    color: '#92400e',
    formColumn: { column_id: null, others_specify: 'FUEL PURCH' },
    buildDetails: (f) =>
      buildFuelActivityPayload('genset_fuel_purchase', f.fuel, {
        vehicleType: f.vehicleType,
        plateNumber: f.plateNumber,
        driverName: f.driverName,
      }),
    formatTelemetry: (act) => {
      const f = hydrateFuelActivitiesDetails(act.details ?? {});
      const parts: string[] = [];
      if (f.litersAmount) parts.push(`+${f.litersAmount} L ${f.fuelType}`);
      if (f.containerDescription) parts.push(`Containers: ${f.containerDescription}`);
      if (f.supplierStation || f.receiptNumber) {
        parts.push([f.supplierStation, f.receiptNumber ? `OR #${f.receiptNumber}` : ''].filter(Boolean).join(' · '));
      }
      if (f.totalCostPhp) parts.push(`Php ${f.totalCostPhp}`);
      return parts;
    },
    parameterSpecs: GENSET_FUEL_PURCHASE_SPECS,
  },
  {
    id: 'genset_fuel_distribution',
    label: 'Genset Fuel Distribution',
    shortLabel: 'Fuel Distrib',
    category: 'plant',
    color: '#b45309',
    formColumn: { column_id: null, others_specify: 'FUEL DIST' },
    buildDetails: (f) =>
      buildFuelActivityPayload('genset_fuel_distribution', f.fuel, {
        vehicleType: f.vehicleType,
        plateNumber: f.plateNumber,
        driverName: f.driverName,
      }),
    formatTelemetry: (act) => {
      const d = act.details ?? {};
      const { str } = createDetailReaders(d);
      const f = hydrateFuelActivitiesDetails(d);
      const parts: string[] = [];
      const validDrops = f.fuelDistributions.filter((s) => s.destinationSite.trim() || s.liters.trim());
      const { totalLiters, validStopCount } = computeTotalDistributedLiters(validDrops);
      if (totalLiters > 0) {
        parts.push(`Total Distributed: ${totalLiters} L ${f.fuelType} (${validStopCount} site(s))`);
      }
      if (validDrops.length > 0) {
        parts.push(validDrops.map((s) => `${s.destinationSite || 'Site'}: ${s.liters || '—'}L`).join(', '));
      }
      const veh = [str('vehicleType'), str('plateNumber') ? `(${str('plateNumber')})` : ''].filter(Boolean).join(' ');
      if (veh) parts.push(`Transport: ${veh}`);
      return parts;
    },
    parameterSpecs: GENSET_FUEL_DISTRIBUTION_SPECS,
  },
];
