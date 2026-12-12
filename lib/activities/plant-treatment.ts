import {
  calcDurationMinutes,
  createDetailReaders,
  scalarStr,
  withUnit,
  type ActivityFieldSpec,
  type ActivityPlugin,
} from './types.ts';
import {
  buildFacilityOutagePayload,
  describeCause,
  FACILITY_OUTAGE_ACTIVITY_TYPE,
  validateFacilityOutage,
} from '../facility-outage.ts';
import {
  DESLUDGING_ACTIVITY_TYPE,
  buildDesludgingPayload,
  extractDesludgingSummary,
  formatDesludgingUnitsShort,
  validateDesludging,
} from '../desludging.ts';
import {
  computeBackwashVolume,
  formatBackwashFlowUnit,
  formatBackwashVolumeModeLabel,
  hydrateBackwashFlowUnit,
  isEstimatedBackwashMode,
  type BackwashVolumeMode,
} from '../backwash-volume.ts';
import { parseBackwashUnits, serializeBackwashUnits, validateBackwashUnits } from '../backwash-units.ts';

/** Validates required Start/Completion times, Start Pressure In/Out, Product Turbidity (NTU), and Backwash Water Volume inputs. */
export function validateBackwashTelemetry(input: {
  startedHHMM: string;
  completedHHMM: string;
  backwashPressureInPsi: string;
  backwashPressureOutPsi: string;
  productTurbidityStartNtu: string;
  productTurbidityEndNtu: string;
  backwashVolumeMode: BackwashVolumeMode;
  backwashMeterBefore: string;
  backwashMeterAfter: string;
  backwashPipeDiameterMm?: string;
  backwashOrificePressurePsi?: string;
  backwashDischargeCoeff?: string;
  backwashContainerLiters?: string;
  backwashFillSeconds?: string;
  backwashFlowRate?: string;
}): string | null {
  const durationMin = calcDurationMinutes(input.startedHHMM, input.completedHHMM);
  if (!input.startedHHMM || !input.completedHHMM || !durationMin) {
    return 'Please enter both Start Time and Completion Time for backwash (duration must be > 0 mins).';
  }
  const pInRaw = input.backwashPressureInPsi.trim();
  if (!pInRaw || !Number.isFinite(Number(pInRaw)) || Number(pInRaw) < 0) {
    return 'Please enter Pressure In before backwash starts (PSI, 0 or higher).';
  }
  const pOutRaw = input.backwashPressureOutPsi.trim();
  if (!pOutRaw || !Number.isFinite(Number(pOutRaw)) || Number(pOutRaw) < 0) {
    return 'Please enter Pressure Out before backwash starts (PSI, 0 or higher).';
  }
  const startRaw = input.productTurbidityStartNtu.trim();
  if (!startRaw || !Number.isFinite(Number(startRaw)) || Number(startRaw) < 0) {
    return 'Please enter Product Turbidity at Start of Backwash (NTU, 0 or higher).';
  }
  const endRaw = input.productTurbidityEndNtu.trim();
  if (!endRaw || !Number.isFinite(Number(endRaw)) || Number(endRaw) < 0) {
    return 'Please enter Product Turbidity at End of Backwash (NTU, 0 or higher).';
  }
  if (input.backwashVolumeMode === 'metered') {
    const beforeRaw = input.backwashMeterBefore.trim();
    const beforeNum = Number(beforeRaw);
    if (!beforeRaw || !Number.isFinite(beforeNum) || beforeNum < 0) {
      return 'Please enter Meter Reading Before Backwash (m³, 0 or higher).';
    }
    const afterRaw = input.backwashMeterAfter.trim();
    const afterNum = Number(afterRaw);
    if (!afterRaw || !Number.isFinite(afterNum) || afterNum < 0) {
      return 'Please enter Meter Reading After Backwash (m³, 0 or higher).';
    }
    if (afterNum <= beforeNum) {
      return 'Meter Reading After Backwash must be greater than Before Backwash reading.';
    }
  } else if (input.backwashVolumeMode === 'orifice') {
    const diaRaw = (input.backwashPipeDiameterMm ?? '').trim();
    const diaNum = Number(diaRaw);
    if (!diaRaw || !Number.isFinite(diaNum) || diaNum <= 0) {
      return 'Please enter Backwash Pipe / Drain Diameter (mm, greater than 0).';
    }
    const psiRaw = (input.backwashOrificePressurePsi ?? '').trim();
    const psiNum = Number(psiRaw);
    if (!psiRaw || !Number.isFinite(psiNum) || psiNum <= 0) {
      return 'Please enter Pressure During Backwash (PSI, greater than 0).';
    }
    const muRaw = (input.backwashDischargeCoeff ?? '0.6').trim();
    const muNum = muRaw === '' ? 0.6 : Number(muRaw);
    if (!Number.isFinite(muNum) || muNum <= 0 || muNum > 1) {
      return 'Discharge coefficient (μ) must be between 0.01 and 1.00.';
    }
  } else if (input.backwashVolumeMode === 'bucket_test') {
    const litersRaw = (input.backwashContainerLiters ?? '').trim();
    const litersNum = Number(litersRaw);
    if (!litersRaw || !Number.isFinite(litersNum) || litersNum <= 0) {
      return 'Please enter Test Container Volume (liters, greater than 0).';
    }
    const secRaw = (input.backwashFillSeconds ?? '').trim();
    const secNum = Number(secRaw);
    if (!secRaw || !Number.isFinite(secNum) || secNum <= 0) {
      return 'Please enter Time to Fill Container (seconds, greater than 0).';
    }
  } else {
    const flowRaw = (input.backwashFlowRate ?? '').trim();
    const flowNum = Number(flowRaw);
    if (!flowRaw || !Number.isFinite(flowNum) || flowNum <= 0) {
      return 'Please enter Backwash Flow Rate (greater than 0) to calculate water volume.';
    }
  }
  return null;
}

const BACKWASH_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'filterUnit', label: 'Filter Unit' },
  { key: 'backwashDurationMin', label: 'Duration (mins)', format: withUnit('mins') },
  { key: 'backwashPressureInPsi', label: 'Pressure In — Before Backwash (PSI)', format: withUnit('PSI') },
  { key: 'backwashPressureOutPsi', label: 'Pressure Out — Before Backwash (PSI)', format: withUnit('PSI') },
  { key: 'pressurePsi', label: 'Pressure (PSI)', format: withUnit('PSI') },
  { key: 'waterClarity', label: 'Discharge Clarity' },
  { key: 'productTurbidityStartNtu', label: 'Product Turbidity — Start (NTU)', format: withUnit('NTU') },
  { key: 'productTurbidityEndNtu', label: 'Product Turbidity — End (NTU)', format: withUnit('NTU') },
  {
    key: 'backwashVolumeMode',
    label: 'Water Volume Method',
    format: (val) => {
      if (val === 'metered' || val === 'orifice' || val === 'bucket_test' || val === 'flow_rate') {
        return formatBackwashVolumeModeLabel(val);
      }
      return null;
    },
  },
  { key: 'backwashMeterBefore', label: 'Meter Reading — Before Backwash (m³)', format: withUnit('m³') },
  { key: 'backwashMeterAfter', label: 'Meter Reading — After Backwash (m³)', format: withUnit('m³') },
  { key: 'backwashPipeDiameterMm', label: 'Backwash Pipe / Drain Diameter (mm)', format: withUnit('mm') },
  { key: 'backwashOrificePressurePsi', label: 'Pressure During Backwash (PSI)', format: withUnit('PSI') },
  { key: 'backwashDischargeCoeff', label: 'Discharge Coefficient (μ)' },
  { key: 'backwashContainerLiters', label: 'Test Container Volume (L)', format: withUnit('L') },
  { key: 'backwashFillSeconds', label: 'Time to Fill Container (sec)', format: withUnit('sec') },
  { key: 'backwashEstimatedFlowLps', label: 'Computed Backwash Flow Rate (LPS)', format: withUnit('LPS') },
  {
    key: 'backwashFlowRate',
    label: 'Backwash Flow Rate',
    format: (val, d) => {
      const s = scalarStr(val);
      if (!s) return null;
      return `${s} ${formatBackwashFlowUnit(hydrateBackwashFlowUnit(d))}`;
    },
  },
  {
    key: 'backwashVolumeM3',
    label: 'Total Backwash Water Used (m³)',
    format: (val, d) => {
      const s = scalarStr(val);
      if (!s) return null;
      const n = Number(s);
      const formatted = Number.isFinite(n) ? `${n.toFixed(2)} m³` : `${s} m³`;
      if (d.backwashVolumeMode === 'orifice') return `${formatted} (Est. via Orifice Calc)`;
      if (d.backwashVolumeMode === 'bucket_test') return `${formatted} (Est. via Bucket Test)`;
      if (d.backwashVolumeMode === 'flow_rate') return `${formatted} (Est. from Flow × Time)`;
      return formatted;
    },
  },
];

const DESLUDGING_SPECS: readonly ActivityFieldSpec[] = [
  {
    key: 'units',
    label: 'Units Desludged',
    format: (val) => {
      if (!Array.isArray(val) || val.length === 0) return null;
      return formatDesludgingUnitsShort(val) || null;
    },
  },
  {
    key: 'runsCount',
    label: 'Desludge Runs / Cycles',
    format: (val) => {
      const s = scalarStr(val);
      return s ? `${s} run(s)` : null;
    },
  },
  { key: 'dischargeClarity', label: 'Discharge Clarity' },
  { key: 'waterLossM3', label: 'Est. Water Loss (m³)', format: withUnit('m³') },
];

const FACILITY_OUTAGE_SPECS: readonly ActivityFieldSpec[] = [
  {
    key: 'outageEvent',
    label: 'Event',
    format: (v) => (v === 'shutdown' ? 'Shutdown' : v === 'restoration' ? 'Restoration' : null),
  },
  { key: 'outageCause', label: 'Cause', format: (_v, d) => describeCause(d) || null },
];

const THERMAL_SCANNING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'scannedEquipment', label: 'Scanned Equipment' },
  { key: 'maxTempC', label: 'Max Temp (°C)', format: withUnit('°C') },
  { key: 'hotspotFound', label: 'Hotspot Detected?' },
];

const WATER_LEVEL_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'swlMeters', label: 'Static Water Level — SWL (m)', format: withUnit('m') },
  { key: 'pwlMeters', label: 'Pumping Water Level — PWL (m)', format: withUnit('m') },
  { key: 'drawdownMeters', label: 'Drawdown (m)', format: withUnit('m') },
];

export const PLANT_TREATMENT_PLUGINS: readonly ActivityPlugin[] = [
  {
    id: 'backwash',
    label: 'Backwash / MMF Backwashing',
    shortLabel: 'Backwash',
    category: 'plant',
    color: '#7c3aed',
    formColumn: { column_id: null, others_specify: 'BACKWASH' },
    validate: ({ startedHHMM, completedHHMM, details, siteOrWell }) =>
      validateBackwashUnits(siteOrWell, details.filterUnit) ??
      validateBackwashTelemetry({
        startedHHMM,
        completedHHMM,
        backwashPressureInPsi: details.backwashPressureInPsi,
        backwashPressureOutPsi: details.backwashPressureOutPsi,
        productTurbidityStartNtu: details.productTurbidityStartNtu,
        productTurbidityEndNtu: details.productTurbidityEndNtu,
        backwashVolumeMode: details.backwashVolumeMode,
        backwashMeterBefore: details.backwashMeterBefore,
        backwashMeterAfter: details.backwashMeterAfter,
        backwashPipeDiameterMm: details.backwashPipeDiameterMm,
        backwashOrificePressurePsi: details.backwashOrificePressurePsi,
        backwashDischargeCoeff: details.backwashDischargeCoeff,
        backwashContainerLiters: details.backwashContainerLiters,
        backwashFillSeconds: details.backwashFillSeconds,
        backwashFlowRate: details.backwashFlowRate,
      }),
    buildDetails: (f) => {
      const vol = computeBackwashVolume({
        mode: f.backwashVolumeMode,
        meterBefore: f.backwashMeterBefore,
        meterAfter: f.backwashMeterAfter,
        pipeDiameterMm: f.backwashPipeDiameterMm,
        orificePressurePsi: f.backwashOrificePressurePsi,
        dischargeCoeff: f.backwashDischargeCoeff,
        containerLiters: f.backwashContainerLiters,
        fillSeconds: f.backwashFillSeconds,
        flowRate: f.backwashFlowRate,
        flowUnit: f.backwashFlowUnit,
        durationMin: f.backwashDurationMin,
      });
      const modeFields: Record<string, unknown> =
        f.backwashVolumeMode === 'metered'
          ? {
              backwashMeterBefore: vol.meterBefore,
              backwashMeterAfter: vol.meterAfter,
            }
          : f.backwashVolumeMode === 'orifice'
            ? {
                backwashPipeDiameterMm: vol.pipeDiameterMm,
                backwashOrificePressurePsi: vol.orificePressurePsi,
                backwashDischargeCoeff: vol.dischargeCoeff,
                backwashEstimatedFlowLps: vol.estimatedFlowLps,
              }
            : f.backwashVolumeMode === 'bucket_test'
              ? {
                  backwashContainerLiters: vol.containerLiters,
                  backwashFillSeconds: vol.fillSeconds,
                  backwashEstimatedFlowLps: vol.estimatedFlowLps,
                }
              : {
                  backwashFlowRate: vol.flowRate,
                  backwashFlowUnit: f.backwashFlowUnit,
                };
      return {
        filterUnit: serializeBackwashUnits(parseBackwashUnits(f.filterUnit)) || null,
        filterUnits: parseBackwashUnits(f.filterUnit),
        backwashDurationMin: f.backwashDurationMin !== '' ? Number(f.backwashDurationMin) : null,
        backwashPressureInPsi: f.backwashPressureInPsi !== '' ? Number(f.backwashPressureInPsi) : null,
        backwashPressureOutPsi: f.backwashPressureOutPsi !== '' ? Number(f.backwashPressureOutPsi) : null,
        waterClarity: f.waterClarity,
        productTurbidityStartNtu: f.productTurbidityStartNtu !== '' ? Number(f.productTurbidityStartNtu) : null,
        productTurbidityEndNtu: f.productTurbidityEndNtu !== '' ? Number(f.productTurbidityEndNtu) : null,
        backwashVolumeMode: f.backwashVolumeMode,
        ...modeFields,
        backwashVolumeM3: vol.volumeM3,
      };
    },
    formatTelemetry: (act) => {
      const d = act.details ?? {};
      const { str, prim } = createDetailReaders(d);
      const parts: string[] = [];
      if (str('filterUnit')) parts.push(`Unit: ${str('filterUnit')}`);
      if (prim('backwashDurationMin') !== null) parts.push(`${prim('backwashDurationMin')} mins`);
      const pIn = prim('backwashPressureInPsi');
      const pOut = prim('backwashPressureOutPsi');
      if (pIn !== null && pOut !== null) {
        parts.push(`Pressure (Before Backwash): ${pIn} in / ${pOut} out PSI`);
      } else if (pIn !== null) {
        parts.push(`Pressure In (Before Backwash): ${pIn} PSI`);
      } else if (pOut !== null) {
        parts.push(`Pressure Out (Before Backwash): ${pOut} PSI`);
      } else if (prim('pressurePsi') !== null) {
        parts.push(`${prim('pressurePsi')} PSI`);
      }
      if (str('waterClarity')) parts.push(`Clarity: ${str('waterClarity')}`);
      const turbStart = prim('productTurbidityStartNtu');
      const turbEnd = prim('productTurbidityEndNtu');
      if (turbStart !== null && turbEnd !== null) {
        parts.push(`Product Turb: ${turbStart} → ${turbEnd} NTU`);
      } else if (turbStart !== null) {
        parts.push(`Product Turb (Start): ${turbStart} NTU`);
      } else if (turbEnd !== null) {
        parts.push(`Product Turb (End): ${turbEnd} NTU`);
      }
      const bwBefore = prim('backwashMeterBefore');
      const bwAfter = prim('backwashMeterAfter');
      if (bwBefore !== null && bwAfter !== null) {
        parts.push(`FM: ${bwBefore} → ${bwAfter} m³`);
      }
      const volM3 = prim('backwashVolumeM3');
      if (volM3 !== null && Number.isFinite(Number(volM3))) {
        parts.push(
          isEstimatedBackwashMode(typeof d.backwashVolumeMode === 'string' ? d.backwashVolumeMode : null)
            ? `Est. Water Used: ${Number(volM3).toFixed(2)} m³`
            : `Water Used: ${Number(volM3).toFixed(2)} m³`,
        );
      }
      return parts;
    },
    parameterSpecs: BACKWASH_SPECS,
    parameterConfig: { skipKeys: new Set(['backwashFlowUnit']) },
  },
  {
    id: DESLUDGING_ACTIVITY_TYPE,
    label: 'Desludging (Clarifier & Floc Tank)',
    shortLabel: 'Desludging',
    category: 'plant',
    color: '#0e7490',
    formColumn: { column_id: null, others_specify: 'W.M' },
    skipDefaultAccountTelemetry: true,
    validate: ({ details, siteOrWell }) => validateDesludging(details.desludging, siteOrWell),
    buildDetails: (f) => buildDesludgingPayload(f.desludging),
    formatTelemetry: (act) => {
      const d = act.details ?? {};
      const summary = extractDesludgingSummary(d, act.site_or_well);
      const parts: string[] = [];
      const shortUnits = formatDesludgingUnitsShort(summary.units);
      if (shortUnits) parts.push(shortUnits);
      const { prim, str } = createDetailReaders(d);
      const rawRuns = prim('runsCount');
      if (rawRuns !== null) parts.push(`${rawRuns} run(s)`);
      if (str('dischargeClarity')) parts.push(`Clarity: ${str('dischargeClarity')}`);
      if (summary.waterLossM3 !== null) parts.push(`Loss: ${summary.waterLossM3} m³`);
      return parts;
    },
    parameterSpecs: DESLUDGING_SPECS,
  },
  {
    id: FACILITY_OUTAGE_ACTIVITY_TYPE,
    label: 'Shutdown / Restoration (Pumphouse & Plant)',
    shortLabel: 'Shutdown/Restore',
    category: 'plant',
    color: '#dc2626',
    formColumn: { column_id: null, others_specify: 'OUTAGE' },
    skipDefaultAccountTelemetry: true,
    validate: (ctx) => validateFacilityOutage(ctx.details),
    buildDetails: (f) => buildFacilityOutagePayload(f),
    formatTelemetry: (act) => {
      const d = act.details ?? {};
      const parts: string[] = [d.outageEvent === 'restoration' ? 'Restored' : 'Shutdown'];
      const cause = describeCause(d);
      if (cause) parts.push(cause);
      return parts;
    },
    parameterSpecs: FACILITY_OUTAGE_SPECS,
  },
  {
    id: 'thermal_scanning',
    label: 'Thermal Scanning',
    shortLabel: 'Thermal Scan',
    category: 'plant',
    color: '#ea580c',
    formColumn: { column_id: null, others_specify: 'THERMAL' },
    buildDetails: (f) => ({
      scannedEquipment: f.scannedEquipment.trim() || null,
      maxTempC: f.maxTempC !== '' ? Number(f.maxTempC) : null,
      hotspotFound: f.hotspotFound,
    }),
    formatTelemetry: (act) => {
      const { str, prim } = createDetailReaders(act.details ?? {});
      const parts: string[] = [];
      if (str('scannedEquipment')) parts.push(`Equip: ${str('scannedEquipment')}`);
      if (prim('maxTempC') !== null) parts.push(`Max: ${prim('maxTempC')}°C`);
      if (str('hotspotFound')) parts.push(`Hotspot: ${str('hotspotFound')}`);
      return parts;
    },
    parameterSpecs: THERMAL_SCANNING_SPECS,
  },
  {
    id: 'water_level_monitoring',
    label: 'Water Level Monitoring (SWL/PWL)',
    shortLabel: 'SWL & PWL',
    category: 'plant',
    color: '#ca8a04',
    formColumn: { column_id: null, others_specify: 'W.M' },
    buildDetails: (f) => {
      const swl = f.swlMeters !== '' ? Number(f.swlMeters) : null;
      const pwl = f.pwlMeters !== '' ? Number(f.pwlMeters) : null;
      return {
        swlMeters: swl,
        pwlMeters: pwl,
        drawdownMeters: swl !== null && pwl !== null ? Math.round((pwl - swl) * 100) / 100 : null,
      };
    },
    formatTelemetry: (act) => {
      const { prim } = createDetailReaders(act.details ?? {});
      const parts: string[] = [];
      if (prim('swlMeters') !== null) parts.push(`SWL: ${prim('swlMeters')}m`);
      if (prim('pwlMeters') !== null) parts.push(`PWL: ${prim('pwlMeters')}m`);
      if (prim('drawdownMeters') !== null) parts.push(`Drawdown: ${prim('drawdownMeters')}m`);
      return parts;
    },
    parameterSpecs: WATER_LEVEL_SPECS,
  },
];
