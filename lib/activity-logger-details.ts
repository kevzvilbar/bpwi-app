import { buildActivityDetailsFromRegistry } from './activities/registry.ts';
import { serializeBackwashUnits } from './backwash-units.ts';
import { hydrateShared } from './meter-registry.ts';
import { hydratePumpHouseReadings, INITIAL_PUMP_HOUSE_READINGS } from './pump-house-readings.ts';
import {
  calcDurationMinutes,
  type ActivityDetailFieldsState,
  type BlowOffItem,
  type HaulingCycleItem,
  type MeterTestCalculation,
  type UsedMaterialItem,
} from './activities/types.ts';
import { validateBackwashTelemetry } from './activities/plant.ts';
import {
  isMeterFieldActivity,
  isMeterServiceActivity,
  validateMeterServiceReading,
} from './activities/metering.ts';
import {
  INITIAL_WELL_PULLOUT_DETAILS,
  hydrateWellPulloutDetails,
  type WellPulloutFormDetails,
} from './well-pullout-types.ts';
import {
  INITIAL_TANK_CLEANING_DETAILS,
  hydrateTankCleaningDetails,
  type TankCleaningFormDetails,
} from './tank-cleaning-types.ts';
import {
  INITIAL_LEAK_LOSS_STATE,
  hydrateLeakLossDetails,
  type LeakVolumeLossFormState,
} from './leak-volume-loss.ts';
import {
  hydrateFlushingMeterStatus,
  type FlushingMeterStatus,
} from './flushing-volume.ts';
import {
  INITIAL_FUEL_ACTIVITIES_STATE,
  hydrateFuelActivitiesDetails,
  type FuelActivitiesFormState,
} from './fuel-activities.ts';
import {
  INITIAL_CHLORINE_REFILL_STATE,
  hydrateChlorineRefillDetails,
  type ChlorineRefillFormState,
} from './chlorine-refill.ts';
import {
  INITIAL_CHEMICAL_DOSING_STATE,
  hydrateChemicalDosingDetails,
  type ChemicalDosingFormState,
} from './chemical-dosing.ts';
import {
  INITIAL_BAG_FILTER_STATE,
  hydrateBagFilterDetails,
  type BagFilterFormState,
} from './bag-filter.ts';
import {
  INITIAL_STOCK_TRANSFER_STATE,
  hydrateStockTransferDetails,
  type StockTransferFormState,
} from './stock-transfer.ts';
import {
  INITIAL_GENSET_MONITORING_STATE,
  hydrateGensetMonitoringDetails,
  type GensetMonitoringFormState,
} from './genset-monitoring.ts';
import {
  hydrateBackwashFlowUnit,
  hydrateBackwashVolumeMode,
  type BackwashFlowUnit,
  type BackwashVolumeMode,
} from './backwash-volume.ts';
import {
  INITIAL_PRODUCTION_METER_STATE,
  hydrateProductionMeterDetails,
  type ProductionMeterFormState,
} from './production-meter-reading.ts';
import {
  INITIAL_DESLUDGING_STATE,
  hydrateDesludgingDetails,
  type DesludgingFormState,
} from './desludging.ts';
import {
  INITIAL_PLANT_METER_REPAIR_STATE,
  hydratePlantMeterRepairDetails,
  type PlantMeterRepairFormState,
} from './activities/plant-meter-repair.ts';
import { INITIAL_EQUIPMENT_REPAIR_STATE, hydrateEquipmentRepairDetails, type EquipmentRepairFormState } from './activities/equipment-repair.ts';
export type {
  ActivityDetailFieldsState,
  BackwashFlowUnit,
  BackwashVolumeMode,
  BagFilterFormState,
  BlowOffItem,
  ChemicalDosingFormState,
  ChlorineRefillFormState,
  DesludgingFormState,
  FlushingMeterStatus,
  FuelActivitiesFormState,
  GensetMonitoringFormState,
  HaulingCycleItem,
  LeakVolumeLossFormState,
  PlantMeterRepairFormState,
  EquipmentRepairFormState,
  ProductionMeterFormState,
  StockTransferFormState,
  TankCleaningFormDetails,
  UsedMaterialItem,
  WellPulloutFormDetails,
};
export type { FuelDistributionStop } from './fuel-activities.ts';
export {
  INITIAL_BAG_FILTER_STATE,
  INITIAL_CHEMICAL_DOSING_STATE,
  INITIAL_CHLORINE_REFILL_STATE,
  INITIAL_DESLUDGING_STATE,
  INITIAL_FUEL_ACTIVITIES_STATE,
  INITIAL_GENSET_MONITORING_STATE,
  INITIAL_LEAK_LOSS_STATE,
  INITIAL_PLANT_METER_REPAIR_STATE,
  INITIAL_PRODUCTION_METER_STATE,
  INITIAL_TANK_CLEANING_DETAILS,
  INITIAL_WELL_PULLOUT_DETAILS,
  calcDurationMinutes,
  isMeterFieldActivity,
  isMeterServiceActivity,
  validateBackwashTelemetry,
  validateMeterServiceReading,
};

export const INITIAL_ACTIVITY_DETAIL_FIELDS: ActivityDetailFieldsState = {
  gensetInitialFuel: '',
  gensetFinalFuel: '',
  runningHours: '',
  gensetCause: 'Routine',
  genset: INITIAL_GENSET_MONITORING_STATE,
  pressurePsi: '',
  flowLps: '',
  totalizerReading: '',
  ...INITIAL_PUMP_HOUSE_READINGS,
  chlorineResidual: '',
  chlorineReagentSachets: '',
  vfdSetFreqHz: '',
  vfdRawPumpFreqHz: '',
  vfdBoosterClarifierMmfFreqHz: '',
  vfdDistributionPumpFreqHz: '',
  flushingMeterStatus: 'metered',
  flushingInitialRead: '',
  flushingFinalRead: '',
  blowOffs: [{ name: 'Blow-off 1', initialRead: '', finalRead: '' }],
  accountNumber: '',
  accountName: '',
  meterBrand: '',
  meterSerialNumber: '',
  meterSize: '1/2"',
  meterNature: 'Old',
  testNature: 'Re-testing',
  refVolumeM3: '0.01',
  initialReading: '',
  reading1: '',
  reading2: '',
  reading3: '',
  witnessedBy: '',
  oldMeterBrand: '',
  oldMeterSerial: '',
  oldMeterReading: '',
  newMeterBrand: '',
  newMeterSerial: '',
  newMeterReading: '',
  currentMeterReading: '',
  isMeterRunning: 'Yes',
  needsDeclogging: 'No',
  pipeSize: '',
  leakType: '',
  usedMaterials: [],
  leakLoss: INITIAL_LEAK_LOSS_STATE,
  vehicleType: '',
  plateNumber: '',
  driverName: '',
  haulingCycles: [{ sourceLocation: '', deliveryLocation: '', volumeM3: '', loadingTime: '', injectionTime: '' }],
  turbidityNtu: '',
  tdsPpm: '',
  rawTurbidityNtu: '',
  productTurbidityNtu: '',
  rawTdsPpm: '',
  productTdsPpm: '',
  phLevel: '',
  samplePoint: '',
  filterUnit: '',
  backwashDurationMin: '',
  backwashPressureInPsi: '',
  backwashPressureOutPsi: '',
  waterClarity: 'Clear',
  productTurbidityStartNtu: '',
  productTurbidityEndNtu: '',
  backwashVolumeMode: 'metered',
  backwashMeterBefore: '',
  backwashMeterAfter: '',
  backwashPipeDiameterMm: '',
  backwashOrificePressurePsi: '',
  backwashDischargeCoeff: '0.6',
  backwashContainerLiters: '20',
  backwashFillSeconds: '',
  backwashFlowRate: '',
  backwashFlowUnit: 'lps',
  scannedEquipment: '',
  maxTempC: '',
  hotspotFound: 'No',
  outageEvent: 'shutdown',
  outageCause: 'grid_outage',
  outageCauseOther: '', outageDate: '', outageTime: '',
  swlMeters: '',
  pwlMeters: '',
  wellPullout: INITIAL_WELL_PULLOUT_DETAILS,
  tankCleaning: INITIAL_TANK_CLEANING_DETAILS,
  fuel: INITIAL_FUEL_ACTIVITIES_STATE,
  chlorine: INITIAL_CHLORINE_REFILL_STATE,
  chemicalDosing: INITIAL_CHEMICAL_DOSING_STATE,
  bagFilter: INITIAL_BAG_FILTER_STATE,
  stockTransfer: INITIAL_STOCK_TRANSFER_STATE,
  productionMeter: INITIAL_PRODUCTION_METER_STATE,
  desludging: INITIAL_DESLUDGING_STATE,
  plantMeterRepair: INITIAL_PLANT_METER_REPAIR_STATE,
  equipmentRepair: INITIAL_EQUIPMENT_REPAIR_STATE,
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Merges a possibly older persisted draft (`ActivityFormDraft.details`) against
 * `INITIAL_ACTIVITY_DETAIL_FIELDS` so newly added nested sub-objects (e.g.
 * `chemicalDosing`, `chlorine`, `fuel`) are never `undefined` after app updates.
 */
export function mergeActivityDetailDefaults(
  raw: Partial<ActivityDetailFieldsState> | null | undefined,
): ActivityDetailFieldsState {
  const src = isRecord(raw) ? (raw as Partial<ActivityDetailFieldsState>) : {};
  const rawFuel = isRecord(src.fuel) ? src.fuel : undefined;
  const rawBf = isRecord(src.bagFilter) ? src.bagFilter : undefined;
  const rawXfer = isRecord(src.stockTransfer) ? src.stockTransfer : undefined;
  const rawDesludge = isRecord(src.desludging) ? src.desludging : undefined;
  return {
    ...INITIAL_ACTIVITY_DETAIL_FIELDS,
    ...src,
    genset: {
      ...INITIAL_GENSET_MONITORING_STATE,
      ...(isRecord(src.genset) ? src.genset : {}),
    },
    leakLoss: {
      ...INITIAL_LEAK_LOSS_STATE,
      ...(isRecord(src.leakLoss) ? src.leakLoss : {}),
    },
    wellPullout: {
      ...INITIAL_WELL_PULLOUT_DETAILS,
      ...(isRecord(src.wellPullout) ? src.wellPullout : {}),
    },
    tankCleaning: {
      ...INITIAL_TANK_CLEANING_DETAILS,
      ...(isRecord(src.tankCleaning) ? src.tankCleaning : {}),
    },
    fuel: {
      ...INITIAL_FUEL_ACTIVITIES_STATE,
      ...(rawFuel ?? {}),
      fuelDistributions:
        Array.isArray(rawFuel?.fuelDistributions) && rawFuel.fuelDistributions.length > 0
          ? rawFuel.fuelDistributions
          : INITIAL_FUEL_ACTIVITIES_STATE.fuelDistributions.map((row) => ({ ...row })),
    },
    chlorine: {
      ...INITIAL_CHLORINE_REFILL_STATE,
      ...(isRecord(src.chlorine) ? src.chlorine : {}),
    },
    chemicalDosing: {
      ...INITIAL_CHEMICAL_DOSING_STATE,
      ...(isRecord(src.chemicalDosing) ? src.chemicalDosing : {}),
    },
    bagFilter: {
      ...INITIAL_BAG_FILTER_STATE,
      ...(rawBf ?? {}),
      housings: Array.isArray(rawBf?.housings) ? (rawBf.housings as string[]) : [],
    },
    stockTransfer: {
      ...INITIAL_STOCK_TRANSFER_STATE,
      ...(rawXfer ?? {}),
      items:
        Array.isArray(rawXfer?.items) && rawXfer.items.length > 0
          ? rawXfer.items
          : INITIAL_STOCK_TRANSFER_STATE.items.map((row) => ({ ...row })),
    },
    productionMeter: {
      ...INITIAL_PRODUCTION_METER_STATE,
      ...(isRecord(src.productionMeter) ? src.productionMeter : {}),
    },
    desludging: {
      ...INITIAL_DESLUDGING_STATE,
      ...(rawDesludge ?? {}),
      units: Array.isArray(rawDesludge?.units) ? rawDesludge.units : [],
    },
    plantMeterRepair: {
      ...INITIAL_PLANT_METER_REPAIR_STATE,
      ...(isRecord(src.plantMeterRepair) ? src.plantMeterRepair : {}),
    },
    equipmentRepair: { ...INITIAL_EQUIPMENT_REPAIR_STATE, ...(isRecord(src.equipmentRepair) ? src.equipmentRepair : {}) },
    blowOffs:
      Array.isArray(src.blowOffs) && src.blowOffs.length > 0
        ? src.blowOffs
        : [{ name: 'Blow-off 1', initialRead: '', finalRead: '' }],
    usedMaterials: Array.isArray(src.usedMaterials) ? src.usedMaterials : [],
    haulingCycles:
      Array.isArray(src.haulingCycles) && src.haulingCycles.length > 0
        ? src.haulingCycles
        : [{ sourceLocation: '', deliveryLocation: '', volumeM3: '', loadingTime: '', injectionTime: '' }],
  };
}

const optStr = (v: unknown): string | undefined =>
  v != null && String(v) !== '' ? String(v) : undefined;

export function hydrateActivityDetailFields(
  d: Record<string, unknown>,
): ActivityDetailFieldsState {
  const next: ActivityDetailFieldsState = {
    ...INITIAL_ACTIVITY_DETAIL_FIELDS,
    blowOffs: [{ name: 'Blow-off 1', initialRead: '', finalRead: '' }],
    usedMaterials: [],
    haulingCycles: [{ sourceLocation: '', deliveryLocation: '', volumeM3: '', loadingTime: '', injectionTime: '' }],
  };

  if (d.gensetInitialFuel != null) next.gensetInitialFuel = String(d.gensetInitialFuel);
  if (d.gensetFinalFuel != null) next.gensetFinalFuel = String(d.gensetFinalFuel);
  if (d.runningHours != null) next.runningHours = String(d.runningHours);
  if (d.gensetCause === 'Routine' || d.gensetCause === 'Power Outage' || d.gensetCause === 'PMS') {
    next.gensetCause = d.gensetCause;
  }
  next.genset = hydrateGensetMonitoringDetails(d);
  if (d.pressurePsi != null) next.pressurePsi = String(d.pressurePsi);
  if (d.flowLps != null) next.flowLps = String(d.flowLps);
  if (d.totalizerReading != null) next.totalizerReading = String(d.totalizerReading);
  Object.assign(next, hydratePumpHouseReadings(d), hydrateShared(d));
  if (d.chlorineResidual != null) next.chlorineResidual = String(d.chlorineResidual);
  if (d.chlorineReagentSachets != null) next.chlorineReagentSachets = String(d.chlorineReagentSachets);
  if (d.vfdSetFreqHz != null) next.vfdSetFreqHz = String(d.vfdSetFreqHz);
  if (d.vfdRawPumpFreqHz != null) next.vfdRawPumpFreqHz = String(d.vfdRawPumpFreqHz);
  if (d.vfdBoosterClarifierMmfFreqHz != null) {
    next.vfdBoosterClarifierMmfFreqHz = String(d.vfdBoosterClarifierMmfFreqHz);
  }
  if (d.vfdDistributionPumpFreqHz != null) {
    next.vfdDistributionPumpFreqHz = String(d.vfdDistributionPumpFreqHz);
  }
  next.flushingMeterStatus = hydrateFlushingMeterStatus(d);
  if (d.flushingInitialRead != null) next.flushingInitialRead = String(d.flushingInitialRead);
  if (d.flushingFinalRead != null) next.flushingFinalRead = String(d.flushingFinalRead);

  if (Array.isArray(d.blowOffs) && d.blowOffs.length > 0) {
    const mapped = d.blowOffs.filter(isRecord).map((b) => ({
      name: typeof b.name === 'string' ? b.name : '',
      initialRead: b.initialRead != null ? String(b.initialRead) : '',
      finalRead: b.finalRead != null ? String(b.finalRead) : '',
      ...(b.diameterMm != null && String(b.diameterMm) !== '' ? { diameterMm: String(b.diameterMm) } : {}),
      ...(b.pressurePsi != null && String(b.pressurePsi) !== '' ? { pressurePsi: String(b.pressurePsi) } : {}),
      ...(b.dischargeCoeff != null && String(b.dischargeCoeff) !== '' ? { dischargeCoeff: String(b.dischargeCoeff) } : {}),
      ...(typeof b.startTime === 'string' && b.startTime !== '' ? { startTime: b.startTime } : {}),
      ...(typeof b.endTime === 'string' && b.endTime !== '' ? { endTime: b.endTime } : {}),
      ...(b.durationMinutes != null && String(b.durationMinutes) !== '' ? { durationMinutes: String(b.durationMinutes) } : {}),
    }));
    if (mapped.length > 0) next.blowOffs = mapped;
  }

  if (d.accountNumber) next.accountNumber = String(d.accountNumber);
  if (d.accountName) next.accountName = String(d.accountName);
  if (d.meterBrand) next.meterBrand = String(d.meterBrand);
  if (d.meterSerialNumber) next.meterSerialNumber = String(d.meterSerialNumber);
  if (d.meterSize) next.meterSize = String(d.meterSize);
  if (d.meterNature === 'Old' || d.meterNature === 'New') next.meterNature = d.meterNature;
  if (d.testNature === 'Re-testing' || d.testNature === 'Initial') next.testNature = d.testNature;
  if (d.refVolumeM3 != null) next.refVolumeM3 = String(d.refVolumeM3);
  if (d.initialReading != null) next.initialReading = String(d.initialReading);
  if (d.reading1 != null) next.reading1 = String(d.reading1);
  if (d.reading2 != null) next.reading2 = String(d.reading2);
  if (d.reading3 != null) next.reading3 = String(d.reading3);
  if (d.witnessedBy) next.witnessedBy = String(d.witnessedBy);
  if (d.oldMeterBrand) next.oldMeterBrand = String(d.oldMeterBrand);
  if (d.oldMeterSerial) next.oldMeterSerial = String(d.oldMeterSerial);
  if (d.oldMeterReading != null) next.oldMeterReading = String(d.oldMeterReading);
  if (d.newMeterBrand) next.newMeterBrand = String(d.newMeterBrand);
  if (d.newMeterSerial) next.newMeterSerial = String(d.newMeterSerial);
  if (d.newMeterReading != null) next.newMeterReading = String(d.newMeterReading);
  const serviceReading = d.reconnectionReading ?? d.disconnectionReading ?? d.currentMeterReading;
  if (serviceReading != null) next.currentMeterReading = String(serviceReading);
  if (d.isMeterRunning === 'Yes' || d.isMeterRunning === 'No') next.isMeterRunning = d.isMeterRunning;
  if (d.needsDeclogging === 'No' || d.needsDeclogging === 'Yes') next.needsDeclogging = d.needsDeclogging;
  if (d.pipeSize) next.pipeSize = String(d.pipeSize);
  if (d.leakType) next.leakType = String(d.leakType);

  if (Array.isArray(d.usedMaterials)) {
    next.usedMaterials = d.usedMaterials.filter(isRecord).map((m) => ({
      item: String(m.item ?? ''),
      qty: String(m.qty ?? '1'),
      ...(typeof m.unit === 'string' && m.unit.trim() ? { unit: m.unit.trim() } : {}),
    }));
  }
  next.leakLoss = hydrateLeakLossDetails(d);

  if (d.vehicleType) next.vehicleType = String(d.vehicleType);
  if (d.plateNumber) next.plateNumber = String(d.plateNumber);
  if (d.driverName) next.driverName = String(d.driverName);

  if (Array.isArray(d.haulingCycles) && d.haulingCycles.length > 0) {
    const mapped = d.haulingCycles.filter(isRecord).map((c) => ({
      sourceLocation: typeof c.sourceLocation === 'string' ? c.sourceLocation : '',
      deliveryLocation: typeof c.deliveryLocation === 'string' ? c.deliveryLocation : '',
      volumeM3: optStr(c.volumeM3) ?? '',
      loadingTime: typeof c.loadingTime === 'string' ? c.loadingTime : '',
      injectionTime: typeof c.injectionTime === 'string' ? c.injectionTime : '',
    }));
    if (mapped.length > 0) next.haulingCycles = mapped;
  }

  if (d.turbidityNtu != null) next.turbidityNtu = String(d.turbidityNtu);
  if (d.tdsPpm != null) next.tdsPpm = String(d.tdsPpm);
  if (d.rawTurbidityNtu != null) next.rawTurbidityNtu = String(d.rawTurbidityNtu);
  if (d.productTurbidityNtu != null) next.productTurbidityNtu = String(d.productTurbidityNtu);
  if (d.rawTdsPpm != null) next.rawTdsPpm = String(d.rawTdsPpm);
  if (d.productTdsPpm != null) next.productTdsPpm = String(d.productTdsPpm);
  if (d.phLevel != null) next.phLevel = String(d.phLevel);
  if (d.samplePoint) next.samplePoint = String(d.samplePoint);
  if (Array.isArray(d.filterUnits) && d.filterUnits.length > 0) next.filterUnit = serializeBackwashUnits(d.filterUnits);
  else if (d.filterUnit) next.filterUnit = String(d.filterUnit);
  if (d.backwashDurationMin != null) next.backwashDurationMin = String(d.backwashDurationMin);
  if (d.backwashPressureInPsi != null) next.backwashPressureInPsi = String(d.backwashPressureInPsi);
  if (d.backwashPressureOutPsi != null) next.backwashPressureOutPsi = String(d.backwashPressureOutPsi);
  if (d.waterClarity === 'Clear' || d.waterClarity === 'Slightly Turbid' || d.waterClarity === 'Turbid') {
    next.waterClarity = d.waterClarity;
  }
  if (d.productTurbidityStartNtu != null) next.productTurbidityStartNtu = String(d.productTurbidityStartNtu);
  if (d.productTurbidityEndNtu != null) next.productTurbidityEndNtu = String(d.productTurbidityEndNtu);
  next.backwashVolumeMode = hydrateBackwashVolumeMode(d);
  if (d.backwashMeterBefore != null) next.backwashMeterBefore = String(d.backwashMeterBefore);
  if (d.backwashMeterAfter != null) next.backwashMeterAfter = String(d.backwashMeterAfter);
  if (d.backwashPipeDiameterMm != null) next.backwashPipeDiameterMm = String(d.backwashPipeDiameterMm);
  if (d.backwashOrificePressurePsi != null) next.backwashOrificePressurePsi = String(d.backwashOrificePressurePsi);
  if (d.backwashDischargeCoeff != null) next.backwashDischargeCoeff = String(d.backwashDischargeCoeff);
  if (d.backwashContainerLiters != null) next.backwashContainerLiters = String(d.backwashContainerLiters);
  if (d.backwashFillSeconds != null) next.backwashFillSeconds = String(d.backwashFillSeconds);
  if (d.backwashFlowRate != null) next.backwashFlowRate = String(d.backwashFlowRate);
  next.backwashFlowUnit = hydrateBackwashFlowUnit(d);
  if (d.scannedEquipment) next.scannedEquipment = String(d.scannedEquipment);
  if (d.maxTempC != null) next.maxTempC = String(d.maxTempC);
  if (d.hotspotFound === 'No' || d.hotspotFound === 'Yes') next.hotspotFound = d.hotspotFound;
  if (d.outageEvent === 'shutdown' || d.outageEvent === 'restoration') next.outageEvent = d.outageEvent;
  if (typeof d.outageCause === 'string') next.outageCause = d.outageCause;
  if (typeof d.outageCauseOther === 'string') next.outageCauseOther = d.outageCauseOther;
  if (d.swlMeters != null) next.swlMeters = String(d.swlMeters);
  if (d.pwlMeters != null) next.pwlMeters = String(d.pwlMeters);
  next.wellPullout = hydrateWellPulloutDetails(d);
  next.tankCleaning = hydrateTankCleaningDetails(d);
  next.fuel = hydrateFuelActivitiesDetails(d);
  next.chlorine = hydrateChlorineRefillDetails(d);
  next.chemicalDosing = hydrateChemicalDosingDetails(d);
  next.bagFilter = hydrateBagFilterDetails(d);
  next.stockTransfer = hydrateStockTransferDetails(d);
  next.productionMeter = hydrateProductionMeterDetails(d);
  next.desludging = hydrateDesludgingDetails(d);
  next.plantMeterRepair = hydratePlantMeterRepairDetails(d);
  next.equipmentRepair = hydrateEquipmentRepairDetails(d);

  return next;
}

export function buildActivityDetailsPayload(
  activityType: string,
  f: ActivityDetailFieldsState,
  meterCalc: MeterTestCalculation,
): Record<string, unknown> {
  return buildActivityDetailsFromRegistry(activityType, f, meterCalc);
}

export function currentManilaHHMM(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = parts.find((p) => p.type === 'hour')?.value ?? '08';
  const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

export function toManilaTimestampIso(ymd: string, hhmm: string): string | null {
  if (!ymd || !hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  try {
    return new Date(`${ymd}T${hhmm}:00+08:00`).toISOString();
  } catch {
    return null;
  }
}
