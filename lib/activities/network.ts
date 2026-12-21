import {
  createDetailReaders,
  formatBlowOffs,
  formatHaulingCycles,
  formatUsedMaterials,
  withUnit,
  type ActivityDetailFieldsState,
  type ActivityFieldSpec,
  type ActivityPlugin,
  type DailyActivityRow,
} from './types.ts';
import { buildLeakLossPayload, computeLeakVolumeLoss, hydrateLeakLossDetails } from '../leak-volume-loss.ts';
import {
  computeFlushingVolume,
  formatFlushingMeterStatusLabel,
  hasBlowOffOrificeInputs,
  hydrateFlushingSummaryFromDetails,
} from '../flushing-volume.ts';

const LEAK_REPAIR_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'pipeSize', label: 'Pipe Size & Spec' },
  { key: 'leakType', label: 'Leak Classification / Cause' },
  { key: 'usedMaterials', label: 'Materials Used', format: formatUsedMaterials },
];

const VALVE_REPLACEMENT_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'pipeSize', label: 'Valve / Pipe Size & Spec' },
  { key: 'leakType', label: 'Replacement Cause / Action' },
  { key: 'usedMaterials', label: 'Materials Used', format: formatUsedMaterials },
];

const LOW_PRESSURE_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'accountNumber', label: 'Account #' },
  { key: 'accountName', label: 'Account Name' },
  { key: 'pressurePsi', label: 'Observed Line Pressure (PSI)', format: withUnit('PSI') },
];

const FLUSHING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'flushingInitialRead', label: 'Main Meter Initial (m³)', format: withUnit('m³') },
  { key: 'flushingFinalRead', label: 'Main Meter Final (m³)', format: withUnit('m³') },
  { key: 'blowOffs', label: 'Blow-Off Points', format: formatBlowOffs },
];

const TANKERING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'vehicleType', label: 'Vehicle Type' },
  { key: 'plateNumber', label: 'Plate #' },
  { key: 'driverName', label: 'Driver' },
  { key: 'haulingCycles', label: 'Hauling Trip Cycles', format: formatHaulingCycles },
];

function buildPipeWorkDetails(activityType: string, f: ActivityDetailFieldsState): Record<string, unknown> {
  const leakLoss = activityType === 'leak_repair' ? buildLeakLossPayload(f.leakLoss) : null;
  return {
    pipeSize: f.pipeSize.trim() || null,
    leakType: f.leakType.trim() || null,
    usedMaterials: f.usedMaterials
      .filter((m) => m.item.trim() !== '')
      .map((m) => ({
        item: m.item,
        qty: m.qty,
        ...(m.unit && m.unit.trim() ? { unit: m.unit.trim() } : {}),
      })),
    ...(leakLoss ? { leakLoss } : {}),
  };
}

function formatPipeWorkTelemetry(act: DailyActivityRow): string[] {
  const d = act.details ?? {};
  const { str } = createDetailReaders(d);
  const parts: string[] = [];
  if (str('pipeSize')) parts.push(`Pipe: ${str('pipeSize')}`);
  if (str('leakType')) parts.push(`Cause: ${str('leakType')}`);
  if (act.activity_type === 'leak_repair') {
    const leakState = hydrateLeakLossDetails(d);
    const lossCalc = computeLeakVolumeLoss(leakState);
    if (lossCalc) {
      parts.push(`Est. Water Loss: ${lossCalc.totalVolumeM3.toFixed(2)} m³ (${lossCalc.durationMinutes} min @ ${lossCalc.pressurePsi} PSI)`);
    }
    if (leakState.faultAttribution === 'third_party') {
      parts.push(`Fault: Customer / 3rd-Party${leakState.responsibleParty ? ` (${leakState.responsibleParty})` : ''}`);
    }
  }
  if (Array.isArray(d.usedMaterials) && d.usedMaterials.length > 0) {
    const mats = d.usedMaterials as Array<{ item?: unknown; qty?: unknown; unit?: unknown }>;
    parts.push(
      `Materials: ${mats
        .map((m) => {
          const u = typeof m.unit === 'string' && m.unit.trim() ? ` ${m.unit.trim()}` : '';
          return `${String(m.item ?? '')} (${String(m.qty ?? '')}${u})`;
        })
        .join(', ')}`,
    );
  }
  return parts;
}

function buildPressureComplaintDetails(f: ActivityDetailFieldsState): Record<string, unknown> {
  return {
    accountNumber: f.accountNumber.trim() || null,
    accountName: f.accountName.trim() || null,
    pressurePsi: f.pressurePsi !== '' ? Number(f.pressurePsi) : null,
  };
}

function formatPressureComplaintTelemetry(act: DailyActivityRow): string[] {
  const { prim } = createDetailReaders(act.details ?? {});
  return prim('pressurePsi') !== null ? [`Observed Pressure: ${prim('pressurePsi')} PSI`] : [];
}

export const NETWORK_ACTIVITY_PLUGINS: readonly ActivityPlugin[] = [
  {
    id: 'leak_repair',
    label: 'Leak Repair',
    shortLabel: 'Leak Repair',
    category: 'network',
    color: '#dc2626',
    formColumn: { column_id: 'leak_repair', others_specify: '' },
    specialPrint: { mode: 'leak_volume_loss', label: 'Volume Loss Sheet', color: 'var(--danger)' },
    buildDetails: (f) => buildPipeWorkDetails('leak_repair', f),
    formatTelemetry: formatPipeWorkTelemetry,
    parameterSpecs: LEAK_REPAIR_SPECS,
  },
  {
    id: 'leak_detection',
    label: 'Leak Detection',
    shortLabel: 'Leak Detect',
    category: 'network',
    color: '#ea580c',
    formColumn: { column_id: 'leak_detection', others_specify: '' },
    buildDetails: (f) => buildPipeWorkDetails('leak_detection', f),
    formatTelemetry: formatPipeWorkTelemetry,
    parameterSpecs: LEAK_REPAIR_SPECS,
  },
  {
    id: 'pressure_monitoring',
    label: 'Pressure Monitoring',
    shortLabel: 'Pressure',
    color: '#0369a1',
    category: 'network',
    formColumn: { column_id: null, others_specify: 'PRESSURE MONITORING' },
    validate: ({ details }) => details.pressurePsi.trim() && Number.isFinite(Number(details.pressurePsi)) && Number(details.pressurePsi) >= 0
      ? null : 'Enter the measured pressure in PSI (zero or higher).',
    buildDetails: f => ({ pressurePsi: Number(f.pressurePsi) }),
    formatTelemetry: ({ details: d }) => [
      String(d.pressurePsi) + ' PSI',
      ...(typeof d.minimumPsi === 'number' ? [Number(d.pressurePsi) < d.minimumPsi ? 'Below minimum' : 'Meets minimum'] : []),
    ],
    parameterSpecs: [
      { key: 'pressurePsi', label: 'Network pressure', format: withUnit('PSI') },
      { key: 'minimumPsi', label: 'Point minimum', format: withUnit('PSI') },
      { key: 'pressureArea', label: 'Service area' },
    ],
    parameterConfig: { skipKeys: new Set(['pressurePointId']) },
  },
  {
    id: 'low_pressure',
    label: 'Low Pressure Complaint',
    shortLabel: 'Low Press',
    category: 'network',
    color: '#0369a1',
    formColumn: { column_id: 'lp_insp', others_specify: '' },
    buildDetails: buildPressureComplaintDetails,
    formatTelemetry: formatPressureComplaintTelemetry,
    parameterSpecs: LOW_PRESSURE_SPECS,
  },
  {
    id: 'no_water_supply',
    label: 'No Water Supply Complaint',
    shortLabel: 'No Water',
    category: 'network',
    color: '#b91c1c',
    formColumn: { column_id: 'nw_insp', others_specify: '' },
    buildDetails: buildPressureComplaintDetails,
    formatTelemetry: formatPressureComplaintTelemetry,
    parameterSpecs: LOW_PRESSURE_SPECS,
  },
  {
    id: 'valve_replacement',
    label: 'Valve Replacement',
    shortLabel: 'Valve Repl',
    category: 'network',
    color: '#0f766e',
    formColumn: { column_id: null, others_specify: 'VALVE REPL' },
    buildDetails: (f) => buildPipeWorkDetails('valve_replacement', f),
    formatTelemetry: formatPipeWorkTelemetry,
    parameterSpecs: VALVE_REPLACEMENT_SPECS,
  },
  {
    id: 'flushing',
    label: 'Line Flushing',
    shortLabel: 'Flushing',
    category: 'network',
    color: '#0284c7',
    formColumn: { column_id: 'flushing', others_specify: '' },
    specialPrint: { mode: 'flushing_volume', label: 'Flushing Volume Sheet', color: 'var(--accent)' },
    skipDefaultAccountTelemetry: true,
    buildDetails: (f) => {
      const useOrifice = f.flushingMeterStatus !== 'metered' || hasBlowOffOrificeInputs(f.blowOffs);
      if (!useOrifice) {
        return {
          flushingInitialRead: f.flushingInitialRead ? Number(f.flushingInitialRead) : null,
          flushingFinalRead: f.flushingFinalRead ? Number(f.flushingFinalRead) : null,
          blowOffs: f.blowOffs.map((b) => ({
            name: b.name,
            initialRead: b.initialRead ? Number(b.initialRead) : null,
            finalRead: b.finalRead ? Number(b.finalRead) : null,
          })),
        };
      }
      const summary = computeFlushingVolume({
        meterStatus: f.flushingMeterStatus,
        flushingInitialRead: f.flushingInitialRead,
        flushingFinalRead: f.flushingFinalRead,
        blowOffs: f.blowOffs,
      });
      return {
        flushingMeterStatus: f.flushingMeterStatus,
        flushingInitialRead: null,
        flushingFinalRead: null,
        blowOffs: f.blowOffs.map((b, idx) => {
          const pt = summary.blowOffPoints[idx];
          const orf = pt?.orifice;
          return {
            name: b.name,
            diameterMm: b.diameterMm?.trim() ? Number(b.diameterMm) : null,
            pressurePsi: b.pressurePsi?.trim() ? Number(b.pressurePsi) : null,
            dischargeCoeff: b.dischargeCoeff?.trim() ? Number(b.dischargeCoeff) : 0.6,
            startTime: b.startTime?.trim() || null,
            endTime: b.endTime?.trim() || null,
            durationMinutes: orf ? orf.durationMinutes : b.durationMinutes?.trim() ? Number(b.durationMinutes) : null,
            areaM2: orf ? Number(orf.areaM2.toFixed(6)) : null,
            deltaPa: orf ? Number(orf.deltaPa.toFixed(4)) : null,
            flowM3PerSec: orf ? Number(orf.flowM3PerSec.toFixed(6)) : null,
            volumeM3: pt?.volumeM3 ?? null,
          };
        }),
        flushingVolume: {
          basis: summary.basis,
          totalVolumeM3: summary.totalVolumeM3,
          computedPointCount: summary.computedPointCount,
        },
      };
    },
    formatTelemetry: (act) => {
      const d = act.details ?? {};
      const { prim } = createDetailReaders(d);
      const parts: string[] = [];
      const flushSummary = hydrateFlushingSummaryFromDetails(d);
      if (flushSummary.meterStatus !== 'metered') {
        parts.push(`Meter: ${formatFlushingMeterStatusLabel(flushSummary.meterStatus)}`);
        if (flushSummary.totalVolumeM3 !== null) {
          parts.push(
            `Est. Flushing Vol: ${flushSummary.totalVolumeM3.toFixed(2)} m³ (${flushSummary.computedPointCount} pt${flushSummary.computedPointCount === 1 ? '' : 's'})`,
          );
        }
      } else if (prim('flushingInitialRead') !== null || prim('flushingFinalRead') !== null) {
        parts.push(`Main Read: ${prim('flushingInitialRead') ?? '—'} → ${prim('flushingFinalRead') ?? '—'}`);
      } else if (flushSummary.basis === 'blowoff_meters' && flushSummary.totalVolumeM3 !== null) {
        parts.push(`Flushed Vol: ${flushSummary.totalVolumeM3.toFixed(2)} m³`);
      }
      if (Array.isArray(d.blowOffs) && d.blowOffs.length > 0) {
        parts.push(`${d.blowOffs.length} blow-off point(s)`);
      }
      return parts;
    },
    parameterSpecs: FLUSHING_SPECS,
  },
  {
    id: 'hydro_testing',
    label: 'Hydro Testing',
    shortLabel: 'Hydro Test',
    category: 'network',
    color: '#4f46e5',
    formColumn: { column_id: 'pm_testing', others_specify: '' },
  },
  {
    id: 'tankering',
    label: 'Water Hauling',
    shortLabel: 'Hauling',
    category: 'network',
    color: '#7c3aed',
    formColumn: { column_id: null, others_specify: 'HAULING' },
    buildDetails: (f) => ({
      vehicleType: f.vehicleType.trim() || null,
      plateNumber: f.plateNumber.trim() || null,
      driverName: f.driverName.trim() || null,
      haulingCycles: f.haulingCycles.filter(
        (c) => c.sourceLocation.trim() || c.deliveryLocation.trim() || c.volumeM3.trim(),
      ),
    }),
    formatTelemetry: (act) => {
      const d = act.details ?? {};
      const { str } = createDetailReaders(d);
      const parts: string[] = [];
      if (Array.isArray(d.haulingCycles)) {
        const cycles = d.haulingCycles as Array<{ volumeM3?: unknown }>;
        const totalVol = cycles.reduce((acc: number, c) => acc + (Number(c.volumeM3) || 0), 0);
        parts.push(`${cycles.length} trip(s) · ${totalVol} m³`);
        if (str('plateNumber')) parts.push(`Plate: ${str('plateNumber')}`);
      }
      return parts;
    },
    parameterSpecs: TANKERING_SPECS,
  },
];
