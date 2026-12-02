import { createDetailReaders, withUnit, type ActivityFieldSpec, type ActivityPlugin } from './types.ts';
import { buildFuelActivityPayload, hydrateFuelActivitiesDetails } from '../fuel-activities.ts';

const VEHICLE_FUELING_SPECS: readonly ActivityFieldSpec[] = [
  { key: 'vehicleType', label: 'Vehicle / Unit' },
  { key: 'plateNumber', label: 'Plate #' },
  { key: 'driverName', label: 'Driver' },
  { key: 'fuelType', label: 'Fuel Type' },
  { key: 'litersAdded', label: 'Liters Added (L)', format: withUnit('L') },
  { key: 'odometerKm', label: 'Odometer (km)', format: withUnit('km') },
  { key: 'supplierStation', label: 'Fuel Station / Supplier' },
  { key: 'receiptNumber', label: 'Receipt / PO / Slip #' },
  { key: 'totalCostPhp', label: 'Total Amount (Php)', format: withUnit('Php', 'prefix') },
];

export const GROUNDS_ACTIVITY_PLUGINS: readonly ActivityPlugin[] = [
  {
    id: 'vehicle_fueling',
    label: 'Vehicle Refueling',
    shortLabel: 'Vehicle Fuel',
    category: 'grounds',
    color: '#0f766e',
    formColumn: { column_id: null, others_specify: 'VEHICLE FUEL' },
    buildDetails: (f) =>
      buildFuelActivityPayload('vehicle_fueling', f.fuel, {
        vehicleType: f.vehicleType,
        plateNumber: f.plateNumber,
        driverName: f.driverName,
      }),
    formatTelemetry: (act) => {
      const d = act.details ?? {};
      const { str } = createDetailReaders(d);
      const f = hydrateFuelActivitiesDetails(d);
      const parts: string[] = [];
      const veh = [str('vehicleType'), str('plateNumber') ? `(${str('plateNumber')})` : ''].filter(Boolean).join(' ');
      if (veh) parts.push(veh);
      if (f.litersAmount) parts.push(`+${f.litersAmount} L ${f.fuelType}`);
      if (f.odometerKm) parts.push(`Odometer: ${f.odometerKm} km`);
      if (f.supplierStation || f.receiptNumber) {
        parts.push([f.supplierStation, f.receiptNumber ? `OR #${f.receiptNumber}` : ''].filter(Boolean).join(' · '));
      }
      if (f.totalCostPhp) parts.push(`Php ${f.totalCostPhp}`);
      return parts;
    },
    parameterSpecs: VEHICLE_FUELING_SPECS,
  },
  {
    id: 'garbage_collection',
    label: 'Garbage Collection',
    shortLabel: 'Garbage',
    category: 'grounds',
    color: '#475569',
    formColumn: { column_id: null, others_specify: 'GROUNDS' },
  },
  {
    id: 'plant_watering',
    label: 'Plant Watering',
    shortLabel: 'Grounds',
    category: 'grounds',
    color: '#65a30d',
    formColumn: { column_id: null, others_specify: 'GROUNDS' },
  },
];
