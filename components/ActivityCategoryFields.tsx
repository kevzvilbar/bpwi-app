'use client';

import type { MutableRefObject, ReactNode } from 'react';
import type { computeMeterTestResult } from '@/lib/activity-types';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import SharedMeterFields from './activity-fields/SharedMeterFields';
import WellPulloutFields from '@/components/WellPulloutFields';
import TankCleaningFields from '@/components/TankCleaningFields';
import LeakRepairFields from '@/components/LeakRepairFields';
import FlushingFields from '@/components/FlushingFields';
import FuelActivityFields from '@/components/FuelActivityFields';
import ChlorineRefillFields from '@/components/ChlorineRefillFields';
import ChemicalDosingFields from '@/components/ChemicalDosingFields';
import BagFilterFields from '@/components/BagFilterFields';
import StockTransferFields from '@/components/StockTransferFields';
import GensetMonitoringFields from '@/components/GensetMonitoringFields';
import ProductionMeterFields from '@/components/ProductionMeterFields';
import DesludgingFields from '@/components/DesludgingFields';
import { CHEMICAL_DOSING_ACTIVITY_TYPE } from '@/lib/chemical-dosing';
import { DESLUDGING_ACTIVITY_TYPE } from '@/lib/desludging';
import { BAG_FILTER_ACTIVITY_TYPE } from '@/lib/bag-filter';
import { STOCK_TRANSFER_ACTIVITY_TYPE } from '@/lib/stock-transfer';
import { PRODUCTION_METER_ACTIVITY_TYPE } from '@/lib/production-meter-reading';
import { PLANT_METER_REPAIR_ACTIVITY_TYPE } from '@/lib/activities/plant-meter-repair';
import PlantMeterRepairFields from '@/components/pavia-plant/PlantMeterRepairFields';
import { EQUIPMENT_REPAIR_ACTIVITY_TYPE } from '@/lib/activities/equipment-repair';
import { EquipmentRepairFields } from '@/components/activity-fields/EquipmentRepairFields';
import BackwashFields from '@/components/activity-fields/BackwashFields';
import {
  MeterFieldActivityFields,
  MeterServiceFields,
  MeterTestFields,
} from '@/components/activity-fields/MeteringFields';
import {
  PumpMonitoringFields,
  ThermalScanningFields,
  FacilityOutageFields,
  WaterLevelFields,
  WaterSamplingFields,
} from '@/components/activity-fields/PlantTelemetryFields';
import {
  PressureComplaintFields,
  TankeringFields,
} from '@/components/activity-fields/NetworkGeneralFields';

interface ActivityCategoryFieldsProps {
  activityType: string;
  fields: ActivityDetailFieldsState;
  setFields: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
  meterCalc: ReturnType<typeof computeMeterTestResult>;
  sigCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  sigDrawingRef: MutableRefObject<boolean>;
  setHasSignature: (v: boolean) => void;
  activityDate?: string;
  editingId?: string;
  dateCorrection?: React.ReactNode;
  gensetId?: string | null;
  meterLocation?: string;
  leadOpName?: string;
  performedBySummary?: string;
  siteOrWell?: string;
  pressureMinimum?: number | null;
  savedSiteNames?: string[];
}

type FieldRenderer = (props: ActivityCategoryFieldsProps) => ReactNode;

const renderMeterField: FieldRenderer = (p) => (
  <MeterFieldActivityFields fields={p.fields} setFields={p.setFields} />
);
const renderMeterService: FieldRenderer = (p) => (
  <MeterServiceFields activityType={p.activityType} fields={p.fields} setFields={p.setFields} />
);
const renderPipeWork: FieldRenderer = (p) => (
  <LeakRepairFields activityType={p.activityType} fields={p.fields} setFields={p.setFields} />
);
const renderPressureComplaint: FieldRenderer = (p) => (
  <PressureComplaintFields activityType={p.activityType} fields={p.fields} setFields={p.setFields} />
);
const renderFuelActivity: FieldRenderer = (p) => (
  <FuelActivityFields
    activityType={p.activityType}
    fields={p.fields}
    setFields={p.setFields}
    leadOpName={p.leadOpName}
  />
);

const renderSharedMeter: FieldRenderer = p => <SharedMeterFields key={p.activityType+(p.siteOrWell||'')} repair={p.activityType==='meter_repair'}
  fields={p.fields} date={p.activityDate} site={p.siteOrWell} editingId={p.editingId}
  patch={change=>p.setFields(prev=>({...prev,...change}))}/>;

const ACTIVITY_FIELD_RENDERERS: Record<string, FieldRenderer> = {
  meter_reading: renderSharedMeter,
  meter_repair: renderSharedMeter,
  genset_monitoring: (p) => <GensetMonitoringFields gensetId={p.gensetId} editing={!!p.editingId} fields={p.fields} setFields={p.setFields} />,
  pump_monitoring: (p) => (
    <PumpMonitoringFields meterLocation={p.meterLocation} editingId={p.editingId} activityDate={p.activityDate} fields={p.fields} setFields={p.setFields} siteOrWell={p.siteOrWell} />
  ),
  flushing: (p) => <FlushingFields fields={p.fields} setFields={p.setFields} />,
  vehicle_fueling: renderFuelActivity,
  genset_fuel_refill: renderFuelActivity,
  genset_fuel_purchase: renderFuelActivity,
  genset_fuel_distribution: renderFuelActivity,
  meter_test: (p) => (
    <MeterTestFields
      fields={p.fields}
      setFields={p.setFields}
      meterCalc={p.meterCalc}
      sigCanvasRef={p.sigCanvasRef}
      sigDrawingRef={p.sigDrawingRef}
      setHasSignature={p.setHasSignature}
    />
  ),
  reconnection: renderMeterService,
  disconnection: renderMeterService,
  meter_inst: renderMeterField,
  meter_replacement: renderMeterField,
  meter_relocation: renderMeterField,
  meter_check_indiv: renderMeterField,
  meter_check_bulk: renderMeterField,
  leak_repair: renderPipeWork,
  leak_detection: renderPipeWork,
  valve_replacement: renderPipeWork,
  pressure_monitoring: ({ fields, setFields, pressureMinimum }) => (
    <label className="field-subpanel stack-xs">
      <strong>Line pressure (PSI) *</strong>
      <input className="input" aria-label="Line pressure (PSI)" type="number" min="0" step="any" required
        inputMode="decimal" placeholder="Enter gauge reading" value={fields.pressurePsi}
        onChange={e => { const pressurePsi = e.target.value; setFields(prev => ({ ...prev, pressurePsi })); }} />
      {pressureMinimum != null && <span role="status" className={fields.pressurePsi && Number(fields.pressurePsi) < pressureMinimum ? 'tone-warn' : ''}>
        {fields.pressurePsi && (Number(fields.pressurePsi) < pressureMinimum ? 'Below minimum. ' : 'Meets minimum. ')}
        Point minimum {pressureMinimum} PSI
      </span>}
    </label>
  ),
  low_pressure: renderPressureComplaint,
  no_water_supply: renderPressureComplaint,
  tankering: (p) => <TankeringFields fields={p.fields} setFields={p.setFields} leadOpName={p.leadOpName} />,
  chlorine_refill: (p) => (
    <ChlorineRefillFields fields={p.fields} setFields={p.setFields} siteOrWell={p.siteOrWell} />
  ),
  [CHEMICAL_DOSING_ACTIVITY_TYPE]: (p) => <ChemicalDosingFields fields={p.fields} setFields={p.setFields} editingId={p.editingId} site={p.siteOrWell} />,
  [BAG_FILTER_ACTIVITY_TYPE]: (p) => (
    <BagFilterFields fields={p.fields} setFields={p.setFields} siteOrWell={p.siteOrWell} />
  ),
  [STOCK_TRANSFER_ACTIVITY_TYPE]: (p) => (
    <StockTransferFields
      fields={p.fields}
      setFields={p.setFields}
      siteOrWell={p.siteOrWell}
      savedSiteNames={p.savedSiteNames}
    />
  ),
  [PRODUCTION_METER_ACTIVITY_TYPE]: (p) => (
    <ProductionMeterFields
      fields={p.fields}
      setFields={p.setFields}
      activityDate={p.activityDate}
    />
  ),
  water_sampling: (p) => (
    <WaterSamplingFields fields={p.fields} setFields={p.setFields} siteOrWell={p.siteOrWell} />
  ),
  backwash: (p) => <BackwashFields fields={p.fields} setFields={p.setFields} siteOrWell={p.siteOrWell} />,
  [DESLUDGING_ACTIVITY_TYPE]: (p) => <DesludgingFields fields={p.fields} setFields={p.setFields} />,
  [PLANT_METER_REPAIR_ACTIVITY_TYPE]: (p) => <PlantMeterRepairFields fields={p.fields} setFields={p.setFields} />,
  [EQUIPMENT_REPAIR_ACTIVITY_TYPE]: (p) => <EquipmentRepairFields fields={p.fields} setFields={p.setFields} />,
  facility_outage: (p) => <FacilityOutageFields dateCorrection={p.dateCorrection} fields={p.fields} setFields={p.setFields} activityDate={p.activityDate} editingId={p.editingId} />,
  thermal_scanning: (p) => <ThermalScanningFields fields={p.fields} setFields={p.setFields} />,
  water_level_monitoring: (p) => <WaterLevelFields fields={p.fields} setFields={p.setFields} />,
  well_pull_out: (p) => (
    <WellPulloutFields
      value={p.fields.wellPullout}
      onChange={(wellPullout) => p.setFields((prev) => ({ ...prev, wellPullout }))}
      activityDate={p.activityDate}
      performedBySummary={p.performedBySummary}
    />
  ),
  tank_cleaning: (p) => (
    <TankCleaningFields
      value={p.fields.tankCleaning}
      onChange={(tankCleaning) => p.setFields((prev) => ({ ...prev, tankCleaning }))}
      activityDate={p.activityDate}
      leadOpName={p.leadOpName ?? p.performedBySummary}
    />
  ),
};

export default function ActivityCategoryFields(props: ActivityCategoryFieldsProps) {
  const render = ACTIVITY_FIELD_RENDERERS[props.activityType];
  return render ? <>{render(props)}</> : null;
}
