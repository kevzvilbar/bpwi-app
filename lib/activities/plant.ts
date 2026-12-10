import {
  calcDurationMinutes,
  createDetailReaders,
  formatFuelDistributions,
  formatTriplet,
  scalarStr,
  withUnit,
  yesOnlyBool,
  type ActivityFieldSpec,
  type ActivityParameterRow,
  type ActivityPlugin,
} from './types.ts';
import {
  buildFacilityOutagePayload,
  describeCause,
  FACILITY_OUTAGE_ACTIVITY_TYPE,
  validateFacilityOutage,
} from '../facility-outage.ts';
import { buildWellPulloutPayload, hydrateWellPulloutDetails } from '../well-pullout-types.ts';
import {
  buildTankCleaningPayload,
  computeTankDowntime,
  evaluateTankWaterQuality,
  hydrateTankCleaningDetails,
} from '../tank-cleaning-types.ts';
import {
  buildFuelActivityPayload,
  computeTotalDistributedLiters,
  hydrateFuelActivitiesDetails,
} from '../fuel-activities.ts';
import {
  buildChlorineRefillPayload,
  CHLORINE_REFILL_ACTIVITY_TYPE,
  describeChlorineRefill,
  validateChlorineRefill,
} from '../chlorine-refill.ts';
import {
  buildChemicalDosingPayload,
  CHEMICAL_DOSING_ACTIVITY_TYPE,
  describeChemicalDosing,
  validateChemicalDosing,
} from '../chemical-dosing.ts';
import {
  BAG_FILTER_ACTIVITY_TYPE,
  buildBagFilterPayload,
  describeBagFilter,
  validateBagFilter,
} from '../bag-filter.ts';
import {
  buildStockTransferPayload,
  describeStockTransfer,
  STOCK_TRANSFER_ACTIVITY_TYPE,
  validateStockTransfer,
} from '../stock-transfer.ts';
import {
  buildProductionMeterPayload,
  describeProductionMeterReading,
  PRODUCTION_METER_ACTIVITY_TYPE,
  validateProductionMeterReading,
} from '../production-meter-reading.ts';
import {
  parseOptionalVfdFreqHz,
  validatePumpVfdFrequencies,
} from '../pump-vfd.ts';
import {
  DESLUDGING_ACTIVITY_TYPE,
  buildDesludgingPayload,
  extractDesludgingSummary,
  formatDesludgingUnitsShort,
  validateDesludging,
} from '../desludging.ts';
import {
  buildGensetMonitoringPayload,
  evaluateGensetHealth,
  formatGensetRunModeShort,
  hasGensetChecklistDetails,
  hydrateGensetMonitoringDetails,
} from '../genset-monitoring.ts';
import {
  computeBackwashVolume,
  formatBackwashFlowUnit,
  formatBackwashVolumeModeLabel,
  hydrateBackwashFlowUnit,
  isEstimatedBackwashMode,
  type BackwashVolumeMode,
} from '../backwash-volume.ts';
import { parseBackwashUnits, serializeBackwashUnits, validateBackwashUnits } from '../backwash-units.ts';
import {
  parseReagentSachets,
  validateChlorineResidualWithReagent,
  validateTankCleaningChlorineReagents,
} from '../chlorine-reagent.ts';
import {
  parseOptionalWaterQualityNum,
  validateWaterQualityReadings,
} from '../water-quality.ts';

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

const PUMP_MONITORING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'pressurePsi', label: 'Pressure (PSI)', format: withUnit('PSI') },
  { key: 'flowLps', label: 'Flow (LPS)', format: withUnit('LPS') },
  { key: 'totalizerReading', label: 'Totalizer (m³)', format: withUnit('m³') },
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

const TANK_CLEANING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'reportNo', label: 'Report No.' },
  { key: 'tankId', label: 'Tank ID / Name' },
  { key: 'tankType', label: 'Tank Type' },
  {
    key: 'tankCapacity',
    label: 'Tank Capacity',
    format: (val, d) => {
      const cap = scalarStr(val);
      if (!cap) return null;
      const unit = scalarStr(d.tankCapacityUnit);
      return unit ? `${cap} ${unit}` : cap;
    },
  },
  { key: 'dateStarted', label: 'Date Started' },
  { key: 'timeStarted', label: 'Time Started' },
  { key: 'dateFinished', label: 'Date Finished' },
  { key: 'timeFinished', label: 'Time Finished' },
  { key: 'totalDowntime', label: 'Total Downtime' },
  { key: 'sanitaryClearance', label: 'Sanitary Clearance' },
  { key: 'scopeSystemIsolation', label: 'Scope: System Isolation', format: yesOnlyBool },
  { key: 'scopeBypassEngaged', label: 'Scope: Bypass Line Engaged', format: yesOnlyBool },
  { key: 'scopeDrainingSludge', label: 'Scope: Draining & Sludge Removal', format: yesOnlyBool },
  { key: 'scopeSurfaceScrubbing', label: 'Scope: Surface Scrubbing & Washing', format: yesOnlyBool },
  { key: 'scopeDisinfection', label: 'Scope: Disinfection & Sanitization', format: yesOnlyBool },
  { key: 'disinfectionContactTime', label: 'Disinfection Contact Time' },
  { key: 'chlorineReagentSachets', label: 'Cl₂ DPD Reagents Used (pcs)', format: withUnit('pcs') },
  { key: 'chlorinePre', label: 'Free Cl₂ — Pre (mg/L)', format: withUnit('mg/L') },
  { key: 'chlorineDisinfection', label: 'Free Cl₂ — Disinfection (ppm)', format: withUnit('ppm') },
  { key: 'chlorinePost', label: 'Free Cl₂ — Post (mg/L)', format: withUnit('mg/L') },
  { key: 'turbidityPre', label: 'Turbidity — Pre (NTU)', format: withUnit('NTU') },
  { key: 'turbidityPost', label: 'Turbidity — Post (NTU)', format: withUnit('NTU') },
  { key: 'phPre', label: 'pH Level — Pre' },
  { key: 'phDisinfection', label: 'pH Level — Disinfection' },
  { key: 'phPost', label: 'pH Level — Post' },
  { key: 'odorPre', label: 'Odor & Appearance — Pre' },
  { key: 'odorPost', label: 'Odor & Appearance — Post' },
  { key: 'disinfectantUsed', label: 'Disinfectant Used' },
  { key: 'disinfectantQuantity', label: 'Total Quantity Used' },
  { key: 'condWallsFloor', label: 'Condition: Interior Walls & Floor' },
  { key: 'remWallsFloor', label: 'Remarks: Interior Walls & Floor' },
  { key: 'condRoofHatch', label: 'Condition: Roof, Ceiling & Manhole Hatch' },
  { key: 'remRoofHatch', label: 'Remarks: Roof, Ceiling & Manhole Hatch' },
  { key: 'condVentsScreen', label: 'Condition: Air Vents & Overflow Screen' },
  { key: 'remVentsScreen', label: 'Remarks: Air Vents & Overflow Screen' },
  { key: 'condValves', label: 'Condition: Inlet, Outlet & Drain Valves' },
  { key: 'remValves', label: 'Remarks: Inlet, Outlet & Drain Valves' },
  { key: 'condLadderGauge', label: 'Condition: Access Ladder & Level Gauge' },
  { key: 'remLadderGauge', label: 'Remarks: Access Ladder & Level Gauge' },
  { key: 'conclusionRecommendations', label: 'Conclusion & Recommendations' },
  { key: 'nextScheduledCleaningDate', label: 'Next Scheduled Cleaning Date' },
  { key: 'startPhotoRemarks', label: 'Start Photo Remarks' },
  { key: 'endPhotoRemarks', label: 'End Photo Remarks' },
  { key: 'notedByName', label: 'Noted By' },
  { key: 'approvedByName', label: 'Approved By' },
];

const TANK_CLEANING_SKIP_KEYS = new Set<string>([
  'tankCleaning',
  'tankCapacityUnit',
  'objective',
  'disinfectionConcentrationPpm',
  'startPhotoTime',
  'endPhotoTime',
]);

const WATER_SAMPLING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'samplePoint', label: 'Sample Point' },
  { key: 'chlorineReagentSachets', label: 'Cl₂ DPD Reagents Used (pcs)', format: withUnit('pcs') },
  { key: 'chlorineResidual', label: 'Free Cl₂ (mg/L)', format: withUnit('mg/L') },
  { key: 'rawTurbidityNtu', label: 'Raw Turbidity (NTU)', format: withUnit('NTU') },
  { key: 'productTurbidityNtu', label: 'Product Turbidity (NTU)', format: withUnit('NTU') },
  { key: 'turbidityNtu', label: 'Turbidity (NTU)', format: withUnit('NTU') },
  { key: 'rawTdsPpm', label: 'Raw TDS (ppm)', format: withUnit('ppm') },
  { key: 'productTdsPpm', label: 'Product TDS (ppm)', format: withUnit('ppm') },
  { key: 'tdsPpm', label: 'TDS (ppm)', format: withUnit('ppm') },
  { key: 'phLevel', label: 'pH Level' },
];

const WELL_PULLOUT_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'projectPumpStation', label: 'Project / Pump Station' },
  { key: 'contractorCoordinator', label: 'Contractor / Site Coordinator' },
  { key: 'timeReportedToEngineer', label: 'Time Reported to Electromech. Eng.' },
  { key: 'arrivalTimeAtSite', label: 'Arrival Time at Site' },
  { key: 'timeOfSetUp', label: 'Time of Set-up' },
  { key: 'dateStarted', label: 'Date Started' },
  { key: 'timeStarted', label: 'Time Started' },
  { key: 'dateFinished', label: 'Date Finished' },
  { key: 'timeFinished', label: 'Time Finished' },
  { key: 'beforePulloutFlowrateLps', label: 'Before Pull-Out Flowrate (LPS)', format: withUnit('LPS') },
  { key: 'beforePulloutPressurePsi', label: 'Before Pull-Out Discharge Pressure (PSI)', format: withUnit('PSI') },
  { key: 'beforePulloutRemarks', label: 'Before Pull-Out Remarks' },
  { key: 'afterPulloutTime', label: 'Time Completed (Pull-Out)' },
  { key: 'afterPulloutRemarks', label: 'After Pull-Out Remarks' },
  { key: 'pulledPumpBrand', label: 'Pulled Pump Brand' },
  { key: 'pulledPumpModel', label: 'Pulled Pump Model' },
  { key: 'pulledPumpStockNo', label: 'Pulled Pump Stock No.' },
  { key: 'pulledMotorBrand', label: 'Pulled Motor Brand' },
  { key: 'pulledMotorHpVoltPhase', label: 'Pulled Motor HP / Voltage / Phase' },
  { key: 'pulledMotorSerialNo', label: 'Pulled Motor Serial No.' },
  { key: 'pulledRiserPipeSizeMm', label: 'Pulled Riser Pipe Size (mm)', format: withUnit('mm') },
  { key: 'pulledRiserPipeMaterial', label: 'Riser Pipe Material' },
  { key: 'pulledRiserPipeCount', label: 'No. of Riser Pipes (Pulled)' },
  { key: 'wellCasingDiameterMm', label: 'Well Casing Dia. (mm)', format: withUnit('mm') },
  { key: 'wellDepthM', label: 'Well Depth (m)', format: withUnit('m') },
  { key: 'pumpSettingM', label: 'Pump Setting (m)', format: withUnit('m') },
  { key: 'swlMeters', label: 'Static Water Level — SWL (m)', format: withUnit('m') },
  { key: 'pwlMeters', label: 'Pumping Water Level — PWL (m)', format: withUnit('m') },
  { key: 'motorControlType', label: 'Motor Control Type' },
  { key: 'pulledCableSizeMm2', label: 'Pulled Cable Size (mm²)', format: withUnit('mm²') },
  { key: 'pulledCableLengthM', label: 'Pulled Cable Length (m)', format: withUnit('m') },
  { key: 'pulledCableSplicingCount', label: 'Pulled # of Splicing' },
  { key: 'pulledOverloadRelayRangeA', label: 'Pulled Overload Relay Range (A)', format: withUnit('A') },
  { key: 'pulledOverloadRelaySettingA', label: 'Pulled Overload Relay Setting (A)', format: withUnit('A') },
  { key: 'pulledMagneticContactorRatingA', label: 'Pulled Contactor Rating (A)', format: withUnit('A') },
  { key: 'beforeInstallTime', label: 'Time Started (Pre-Install)' },
  { key: 'checkNoLooseThread', label: 'Loose Threads on Couplings/Adapters?' },
  { key: 'checkNoVisibleCorrosion', label: 'Visible Damage / Corrosion on Pipes?' },
  { key: 'installPumpBrand', label: 'Installed Pump Brand' },
  { key: 'installPumpModel', label: 'Installed Pump Model' },
  { key: 'installPumpControlNo', label: 'Installed Pump Control No.' },
  { key: 'installPumpStatus', label: 'Installed Pump Status' },
  { key: 'installMotorBrand', label: 'Installed Motor Brand' },
  { key: 'installMotorHpVoltPhase', label: 'Installed Motor HP / Voltage / Phase' },
  { key: 'installMotorSerialNo', label: 'Installed Motor Serial No.' },
  { key: 'installMotorStatus', label: 'Installed Motor Status' },
  { key: 'afterInstallTime', label: 'Time Tested (Post-Install)' },
  { key: 'soundingPipeLengthM', label: 'Sounding Pipe Length (m)', format: withUnit('m') },
  { key: 'afterInstallFlowrateLps', label: 'Post-Install Flowrate (LPS)', format: withUnit('LPS') },
  { key: 'afterInstallPressurePsi', label: 'Post-Install Discharge Pressure (PSI)', format: withUnit('PSI') },
  { key: 'afterInstallRemarks', label: 'Post-Install Remarks' },
  { key: 'operationDuration', label: 'Operation Duration' },
  { key: 'reasonOfPullout', label: 'Reason of Pull-Out' },
  { key: 'overallRemarks', label: 'Over All Remarks' },
  { key: 'performedByContractor', label: 'Performed By (Contractor / Crew)' },
  { key: 'checkedByCoordinator', label: 'Checked By (Site Coordinator / Electrician)' },
  { key: 'notedByEngineer', label: 'Noted By (Electromech. Eng. / Tech. Head)' },
];

const WELL_PULLOUT_SKIP_KEYS = new Set<string>([
  'wellPullout',
  'signatureDataUrl',
  'reportMonth',
  'reportYear',
  'checkElectrodeNotZeroMeg',
  'beforeSpliceRemarks',
  'afterSpliceRemarks',
  'acceptIrAbove2Meg',
  'acceptCurrentWithin14Pct',
  'acceptVoltageWithin10Pct',
  'beforePulloutIrL1',
  'beforePulloutIrL2',
  'beforePulloutIrL3',
  'beforePulloutCurrentL1',
  'beforePulloutCurrentL2',
  'beforePulloutCurrentL3',
  'beforePulloutVoltageL1',
  'beforePulloutVoltageL2',
  'beforePulloutVoltageL3',
  'motorIrBeforeSpliceL1',
  'motorIrBeforeSpliceL2',
  'motorIrBeforeSpliceL3',
  'splicedIrL1',
  'splicedIrL2',
  'splicedIrL3',
  'noLoadCurrentL1',
  'noLoadCurrentL2',
  'noLoadCurrentL3',
  'afterInstallIrL1',
  'afterInstallIrL2',
  'afterInstallIrL3',
  'afterInstallCurrentL1',
  'afterInstallCurrentL2',
  'afterInstallCurrentL3',
  'afterInstallVoltageL1',
  'afterInstallVoltageL2',
  'afterInstallVoltageL3',
]);

export const PLANT_ACTIVITY_PLUGINS: readonly ActivityPlugin[] = [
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
      validatePumpVfdFrequencies(ctx.details),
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
      return {
        pressurePsi: f.pressurePsi ? Number(f.pressurePsi) : null,
        flowLps: f.flowLps ? Number(f.flowLps) : null,
        totalizerReading: f.totalizerReading ? Number(f.totalizerReading) : null,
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
      const parts: string[] = [];
      if (prim('pressurePsi') !== null) parts.push(`${prim('pressurePsi')} PSI`);
      if (prim('flowLps') !== null) parts.push(`${prim('flowLps')} LPS`);
      if (prim('totalizerReading') !== null) parts.push(`Totalizer: ${prim('totalizerReading')} m³`);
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
  },
  {
    id: 'genset_monitoring',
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
          parts.push(`Fuel: ${initFuel ?? '—'} → ${finalFuel ?? '—'}`);
        }
        if (runH !== null) parts.push(`Run: ${runH}h`);
        if (str('gensetCause')) parts.push(`Cause: ${str('gensetCause')}`);
      } else {
        const g = hydrateGensetMonitoringDetails(d);
        const health = evaluateGensetHealth(g);
        const durText = g.runMode !== 'skipped_ran_outage' && g.runDurationMin ? ` (${g.runDurationMin}m)` : '';
        parts.push(`${g.unitFuelType} · ${formatGensetRunModeShort(g.runMode)}${durText}`);
        if (initFuel !== null || finalFuel !== null) {
          parts.push(`Fuel: ${initFuel ?? '—'} → ${finalFuel ?? '—'}`);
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
        // Clean list for reporting; `filterUnit` stays the comma-joined text older screens and logs already read.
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
  {
    id: 'tank_cleaning',
    label: 'Tank Cleaning',
    shortLabel: 'Tank Clean',
    category: 'plant',
    color: '#0d9488',
    formColumn: { column_id: 'tank_cleaning', others_specify: '' },
    specialPrint: { mode: 'tank_cleaning', label: 'Tank Cleaning Report', color: 'var(--ok-fg)' },
    validate: ({ details }) =>
      validateTankCleaningChlorineReagents({
        chlorinePre: details.tankCleaning.chlorinePre,
        chlorinePost: details.tankCleaning.chlorinePost,
        reagentSachets: details.tankCleaning.chlorineReagentSachets,
      }),
    buildDetails: (f) => buildTankCleaningPayload(f.tankCleaning),
    formatTelemetry: (act) => {
      const tc = hydrateTankCleaningDetails(act.details ?? {});
      const parts: string[] = [];
      const tankDesc = [tc.tankId.trim() || act.site_or_well || '', tc.tankType].filter(Boolean).join(' · ');
      const cap = tc.tankCapacity.trim() ? ` (${tc.tankCapacity.trim()} ${tc.tankCapacityUnit})` : '';
      if (tankDesc || cap) parts.push(`Tank: ${tankDesc || 'Tank'}${cap}`);
      const dt =
        tc.totalDowntime.trim() ||
        computeTankDowntime(tc.dateStarted, tc.timeStarted, tc.dateFinished, tc.timeFinished, act.activity_date);
      if (dt) parts.push(`Downtime: ${dt}`);
      const sachets = parseReagentSachets(tc.chlorineReagentSachets);
      if (sachets !== null && Number.isFinite(sachets) && sachets > 0) parts.push(`DPD: ${sachets} pcs`);
      if (tc.chlorinePost.trim()) parts.push(`Post Cl₂: ${tc.chlorinePost.trim()} mg/L`);
      if (tc.turbidityPost.trim()) parts.push(`Turbidity: ${tc.turbidityPost.trim()} NTU`);
      if (tc.phPost.trim()) parts.push(`pH: ${tc.phPost.trim()}`);
      const evalRes = evaluateTankWaterQuality(tc);
      if (evalRes.overall !== 'INCOMPLETE') parts.push(evalRes.overall);
      return parts;
    },
    parameterSpecs: TANK_CLEANING_SPECS,
    parameterConfig: { flattenNestedKey: 'tankCleaning', skipKeys: TANK_CLEANING_SKIP_KEYS },
  },
  {
    id: 'tank_opening',
    label: 'Tank Opening & Closing',
    shortLabel: 'Tank Valve',
    category: 'plant',
    color: '#0f766e',
    formColumn: { column_id: null, others_specify: 'VALVE' },
  },
  {
    id: 'water_sampling',
    label: 'Water Sampling / Chlorination',
    shortLabel: 'Sampling',
    category: 'plant',
    color: '#0891b2',
    formColumn: { column_id: 'wq_insp', others_specify: '' },
    validate: ({ details }) =>
      validateChlorineResidualWithReagent({
        chlorineResidual: details.chlorineResidual,
        reagentSachets: details.chlorineReagentSachets,
        readingLabel: 'Free Cl₂ (mg/L / ppm)',
      }) ?? validateWaterQualityReadings(details),
    buildDetails: (f) => {
      const sachets = parseReagentSachets(f.chlorineReagentSachets);
      const validSachets = sachets !== null && Number.isFinite(sachets) && sachets > 0 ? sachets : null;
      const tds = parseOptionalWaterQualityNum(f.tdsPpm);
      const rawTurb = parseOptionalWaterQualityNum(f.rawTurbidityNtu);
      const prodTurb = parseOptionalWaterQualityNum(f.productTurbidityNtu);
      const rawTds = parseOptionalWaterQualityNum(f.rawTdsPpm);
      const prodTds = parseOptionalWaterQualityNum(f.productTdsPpm);
      return {
        chlorineResidual: f.chlorineResidual !== '' ? Number(f.chlorineResidual) : null,
        ...(validSachets !== null ? { chlorineReagentSachets: validSachets } : {}),
        turbidityNtu: f.turbidityNtu !== '' ? Number(f.turbidityNtu) : null,
        ...(tds !== null && Number.isFinite(tds) ? { tdsPpm: tds } : {}),
        ...(rawTurb !== null && Number.isFinite(rawTurb) ? { rawTurbidityNtu: rawTurb } : {}),
        ...(prodTurb !== null && Number.isFinite(prodTurb) ? { productTurbidityNtu: prodTurb } : {}),
        ...(rawTds !== null && Number.isFinite(rawTds) ? { rawTdsPpm: rawTds } : {}),
        ...(prodTds !== null && Number.isFinite(prodTds) ? { productTdsPpm: prodTds } : {}),
        phLevel: f.phLevel !== '' ? Number(f.phLevel) : null,
        samplePoint: f.samplePoint.trim() || null,
      };
    },
    formatTelemetry: (act) => {
      const { str, prim } = createDetailReaders(act.details ?? {});
      const parts: string[] = [];
      if (str('samplePoint')) parts.push(`Sample Point: ${str('samplePoint')}`);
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
      if (prim('phLevel') !== null) parts.push(`pH: ${prim('phLevel')}`);
      return parts;
    },
    parameterSpecs: WATER_SAMPLING_SPECS,
  },
  {
    id: CHLORINE_REFILL_ACTIVITY_TYPE,
    label: 'Chlorine Refilling (Dosing Drum)',
    shortLabel: 'Cl₂ Refill',
    category: 'plant',
    color: '#0e7490',
    formColumn: { column_id: null, others_specify: 'CHLORINE' },
    validate: ({ details, siteOrWell }) =>
      validateChlorineRefill(details.chlorine, details.chlorineResidual, details.chlorineReagentSachets, siteOrWell),
    buildDetails: (f) =>
      buildChlorineRefillPayload(f.chlorine, f.chlorineResidual, f.chlorineReagentSachets),
    formatTelemetry: (act) => describeChlorineRefill(act.details ?? {}).map((row) => `${row.label}: ${row.value}`),
    formatParameterRowsOverride: (raw) =>
      describeChlorineRefill(raw).map((r, i) => ({
        key: `chlorine_${i}`,
        label: r.label,
        value: r.value,
      })),
  },
  {
    id: CHEMICAL_DOSING_ACTIVITY_TYPE,
    label: 'Chemical Dosing (PAC & Polymer)',
    shortLabel: 'PAC/Polymer',
    category: 'plant',
    color: '#0284c7',
    formColumn: { column_id: null, others_specify: 'PAC/POLY' },
    validate: ({ details }) => validateChemicalDosing(details.chemicalDosing),
    buildDetails: (f) => buildChemicalDosingPayload(f.chemicalDosing),
    formatTelemetry: (act) => describeChemicalDosing(act.details ?? {}).map((r) => `${r.label}: ${r.value}`),
    formatParameterRowsOverride: (raw) =>
      describeChemicalDosing(raw).map((r, i) => ({
        key: `chem_dose_${i}`,
        label: r.label,
        value: r.value,
      })),
  },
  {
    id: BAG_FILTER_ACTIVITY_TYPE,
    label: 'Bag Filter Replacement / Washing',
    shortLabel: 'Bag Filter',
    category: 'plant',
    color: '#0369a1',
    formColumn: { column_id: null, others_specify: 'BAG FILTER' },
    validate: ({ details }) => validateBagFilter(details.bagFilter),
    buildDetails: (f) => buildBagFilterPayload(f.bagFilter),
    formatTelemetry: (act) => describeBagFilter(act.details ?? {}).map((r) => `${r.label}: ${r.value}`),
    formatParameterRowsOverride: (raw) =>
      describeBagFilter(raw).map((r, i) => ({
        key: `bag_filter_${i}`,
        label: r.label,
        value: r.value,
      })),
  },
  {
    id: STOCK_TRANSFER_ACTIVITY_TYPE,
    label: 'Chemical & Stock Transfer',
    shortLabel: 'Stock Transfer',
    category: 'plant',
    color: '#0d9488',
    formColumn: { column_id: null, others_specify: 'STOCK XFER' },
    validate: ({ details, siteOrWell }) => validateStockTransfer(details.stockTransfer, siteOrWell),
    buildDetails: (f) => buildStockTransferPayload(f.stockTransfer),
    formatTelemetry: (act) =>
      describeStockTransfer(act.details ?? {}, act.site_or_well).map((r) => `${r.label}: ${r.value}`),
    formatParameterRowsOverride: (raw) =>
      describeStockTransfer(raw).map((r, i) => ({
        key: `stock_xfer_${i}`,
        label: r.label,
        value: r.value,
      })),
  },
  {
    id: PRODUCTION_METER_ACTIVITY_TYPE,
    label: 'Production Meter Reading (NWRB)',
    shortLabel: 'Prod Meter',
    category: 'plant',
    color: '#0369a1',
    formColumn: { column_id: null, others_specify: 'NWRB METER' },
    validate: ({ details, siteOrWell }) => validateProductionMeterReading(details.productionMeter, siteOrWell),
    buildDetails: (f) => buildProductionMeterPayload(f.productionMeter),
    formatTelemetry: (act) =>
      describeProductionMeterReading(act.details ?? {}).map((r) => `${r.label}: ${r.value}`),
    formatParameterRowsOverride: (raw) =>
      describeProductionMeterReading(raw).map((r, i) => ({
        key: `prod_meter_${i}`,
        label: r.label,
        value: r.value,
      })),
  },
  {
    id: 'well_pull_out',
    label: 'Deep Well Pump & Motor Pull-Out',
    shortLabel: 'Pull-Out',
    category: 'plant',
    color: '#db2777',
    formColumn: { column_id: 'pm_pull_out', others_specify: '' },
    specialPrint: { mode: 'well_pull_out', label: 'Pull-Out Form', color: 'var(--accent)' },
    buildDetails: (f) => buildWellPulloutPayload(f.wellPullout),
    formatTelemetry: (act) => {
      const wp = hydrateWellPulloutDetails(act.details ?? {});
      const parts: string[] = [];
      if (wp.reasonOfPullout.trim()) parts.push(`Reason: ${wp.reasonOfPullout.trim()}`);
      const pulled = [wp.pulledPumpBrand.trim(), wp.pulledPumpModel.trim()].filter(Boolean).join(' ');
      if (pulled) parts.push(`Pulled: ${pulled}`);
      const installedBase = [wp.installPumpBrand.trim(), wp.installPumpModel.trim()].filter(Boolean).join(' ');
      if (installedBase) {
        const statusSuffix = wp.installPumpStatus ? ` (${wp.installPumpStatus})` : '';
        parts.push(`Installed: ${installedBase}${statusSuffix}`);
      } else if (wp.installPumpStatus) {
        parts.push(`Installed: ${wp.installPumpStatus}`);
      }
      if (wp.pumpSettingM.trim()) parts.push(`Setting: ${wp.pumpSettingM.trim()}m`);
      if (wp.swlMeters.trim() || wp.pwlMeters.trim()) {
        parts.push(`SWL/PWL: ${wp.swlMeters.trim() || '—'}m/${wp.pwlMeters.trim() || '—'}m`);
      }
      if (wp.operationDuration.trim()) parts.push(`Duration: ${wp.operationDuration.trim()}`);
      return parts;
    },
    parameterSpecs: WELL_PULLOUT_SPECS,
    parameterConfig: { flattenNestedKey: 'wellPullout', skipKeys: WELL_PULLOUT_SKIP_KEYS },
    appendParameterRows: (source): ActivityParameterRow[] => {
      const triplets: ReadonlyArray<[key: string, label: string, keys: readonly [string, string, string], unit: string]> = [
        ['beforePulloutIr', 'Before Pull-Out Insulation Resistance', ['beforePulloutIrL1', 'beforePulloutIrL2', 'beforePulloutIrL3'], 'mΩ'],
        ['beforePulloutCurrent', 'Before Pull-Out Current Reading', ['beforePulloutCurrentL1', 'beforePulloutCurrentL2', 'beforePulloutCurrentL3'], 'A'],
        ['beforePulloutVoltage', 'Before Pull-Out Voltage Reading', ['beforePulloutVoltageL1', 'beforePulloutVoltageL2', 'beforePulloutVoltageL3'], 'V'],
        ['motorIrBeforeSplice', 'Before Splicing IR', ['motorIrBeforeSpliceL1', 'motorIrBeforeSpliceL2', 'motorIrBeforeSpliceL3'], 'MΩ'],
        ['splicedIr', 'After Splicing IR', ['splicedIrL1', 'splicedIrL2', 'splicedIrL3'], 'MΩ'],
        ['noLoadCurrent', 'No Load Current Reading', ['noLoadCurrentL1', 'noLoadCurrentL2', 'noLoadCurrentL3'], 'A'],
        ['afterInstallIr', 'Post-Install Insulation Resistance', ['afterInstallIrL1', 'afterInstallIrL2', 'afterInstallIrL3'], 'MΩ'],
        ['afterInstallCurrent', 'Post-Install Current Reading', ['afterInstallCurrentL1', 'afterInstallCurrentL2', 'afterInstallCurrentL3'], 'A'],
        ['afterInstallVoltage', 'Post-Install Voltage Reading', ['afterInstallVoltageL1', 'afterInstallVoltageL2', 'afterInstallVoltageL3'], 'V'],
      ];
      const extra: ActivityParameterRow[] = [];
      for (const [tKey, label, keys, unit] of triplets) {
        const formatted = formatTriplet(source, keys, unit);
        if (formatted) extra.push({ key: tKey, label, value: formatted });
      }
      return extra;
    },
  },
];
