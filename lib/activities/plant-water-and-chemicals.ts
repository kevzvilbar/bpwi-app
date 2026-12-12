import {
  createDetailReaders,
  withUnit,
  type ActivityFieldSpec,
  type ActivityPlugin,
} from './types.ts';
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
  parseReagentSachets,
  validateChlorineResidualWithReagent,
} from '../chlorine-reagent.ts';
import {
  parseOptionalWaterQualityNum,
  validateWaterQualityReadings,
} from '../water-quality.ts';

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

export const PLANT_WATER_AND_CHEMICAL_PLUGINS: readonly ActivityPlugin[] = [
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
];
