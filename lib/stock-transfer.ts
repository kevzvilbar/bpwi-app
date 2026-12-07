/**
 * Pure domain helpers for transferring Chlorine (Granules & Liquid), PAC, Polymer (Cationic),
 * and Micron Bag Filters between plants/wells (`stock_transfer` field activity & `/inventory` transfers).
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

import { normalizeSiteToken, roundChemQty } from './chemical-dosing.ts';

export const STOCK_TRANSFER_ACTIVITY_TYPE = 'stock_transfer';

export type StockTransferItemCode =
  | 'CHLORINE_GRAN'
  | 'CHLORINE_LIQ'
  | 'CHLORINE_REAGENT'
  | 'PAC'
  | 'POLYMER_CATIONIC'
  | 'BAG_FILTER_5UM'
  | 'BAG_FILTER_50UM'
  | 'BAG_FILTER_100UM'
  | 'BAG_FILTER_150UM'
  | 'BAG_FILTER_5UM_WASHED'
  | 'BAG_FILTER_50UM_WASHED'
  | 'BAG_FILTER_100UM_WASHED'
  | 'BAG_FILTER_150UM_WASHED';

export interface TransferPackPreset {
  id: string;
  label: string;
  shortLabel: string;
  factor: number;
}

export interface StockTransferItemSpec {
  code: StockTransferItemCode;
  label: string;
  shortLabel: string;
  baseUnit: 'kg' | 'L' | 'pcs';
  packOptions: readonly TransferPackPreset[];
}

export const STOCK_TRANSFER_ITEMS: readonly StockTransferItemSpec[] = [
  {
    code: 'CHLORINE_GRAN',
    label: 'Chlorine — Calcium Hypochlorite 70% (Granules)',
    shortLabel: 'Chlorine Granules',
    baseUnit: 'kg',
    packOptions: [
      { id: 'kg', label: 'Kilograms (kg)', shortLabel: 'kg', factor: 1 },
      { id: 'drum_45kg', label: 'Drums (45 kg)', shortLabel: '45 kg drum', factor: 45 },
      { id: 'drum_50kg', label: 'Drums (50 kg)', shortLabel: '50 kg drum', factor: 50 },
      { id: 'pail_25kg', label: 'Pails (25 kg)', shortLabel: '25 kg pail', factor: 25 },
    ],
  },
  {
    code: 'CHLORINE_LIQ',
    label: 'Chlorine — Sodium Hypochlorite 12.5% (Liquid)',
    shortLabel: 'Liquid Chlorine',
    baseUnit: 'L',
    packOptions: [
      { id: 'L', label: 'Liters (L)', shortLabel: 'L', factor: 1 },
      { id: 'carboy_20l', label: 'Carboys (20 L)', shortLabel: '20 L carboy', factor: 20 },
      { id: 'drum_200l', label: 'Drums (200 L)', shortLabel: '200 L drum', factor: 200 },
    ],
  },
  {
    code: 'CHLORINE_REAGENT',
    label: 'Chlorine DPD Reagent (Residual Checking)',
    shortLabel: 'Cl₂ DPD Reagent',
    baseUnit: 'pcs',
    packOptions: [
      { id: 'pcs', label: 'Sachets / Packs (pcs)', shortLabel: 'pc', factor: 1 },
      { id: 'box_100', label: 'Boxes (100 sachets)', shortLabel: '100-pc box', factor: 100 },
    ],
  },
  {
    code: 'PAC',
    label: 'Poly Aluminum Chloride (PAC)',
    shortLabel: 'PAC',
    baseUnit: 'kg',
    packOptions: [
      { id: 'kg', label: 'Kilograms (kg)', shortLabel: 'kg', factor: 1 },
      { id: 'sack_25kg', label: 'Sacks / Bags (25 kg)', shortLabel: '25 kg sack', factor: 25 },
    ],
  },
  {
    code: 'POLYMER_CATIONIC',
    label: 'Polymer (Cationic)',
    shortLabel: 'Polymer (Cationic)',
    baseUnit: 'kg',
    packOptions: [
      { id: 'kg', label: 'Kilograms (kg)', shortLabel: 'kg', factor: 1 },
      { id: 'sack_25kg', label: 'Sacks / Bags (25 kg)', shortLabel: '25 kg sack', factor: 25 },
    ],
  },
  {
    code: 'BAG_FILTER_5UM',
    label: 'Bag Filter — 5 µm (Pavia Plant)',
    shortLabel: 'Bag Filter 5 µm',
    baseUnit: 'pcs',
    packOptions: [{ id: 'pcs', label: 'Pieces (pcs)', shortLabel: 'pc', factor: 1 }],
  },
  {
    code: 'BAG_FILTER_50UM',
    label: 'Bag Filter — 50 µm (Well)',
    shortLabel: 'Bag Filter 50 µm',
    baseUnit: 'pcs',
    packOptions: [{ id: 'pcs', label: 'Pieces (pcs)', shortLabel: 'pc', factor: 1 }],
  },
  {
    code: 'BAG_FILTER_100UM',
    label: 'Bag Filter — 100 µm (Well)',
    shortLabel: 'Bag Filter 100 µm',
    baseUnit: 'pcs',
    packOptions: [{ id: 'pcs', label: 'Pieces (pcs)', shortLabel: 'pc', factor: 1 }],
  },
  {
    code: 'BAG_FILTER_150UM',
    label: 'Bag Filter — 150 µm (Well)',
    shortLabel: 'Bag Filter 150 µm',
    baseUnit: 'pcs',
    packOptions: [{ id: 'pcs', label: 'Pieces (pcs)', shortLabel: 'pc', factor: 1 }],
  },
  {
    code: 'BAG_FILTER_5UM_WASHED',
    label: 'Bag Filter — 5 µm (Washed)',
    shortLabel: 'Washed Bag 5 µm',
    baseUnit: 'pcs',
    packOptions: [{ id: 'pcs', label: 'Pieces (pcs)', shortLabel: 'pc', factor: 1 }],
  },
  {
    code: 'BAG_FILTER_50UM_WASHED',
    label: 'Bag Filter — 50 µm (Washed)',
    shortLabel: 'Washed Bag 50 µm',
    baseUnit: 'pcs',
    packOptions: [{ id: 'pcs', label: 'Pieces (pcs)', shortLabel: 'pc', factor: 1 }],
  },
  {
    code: 'BAG_FILTER_100UM_WASHED',
    label: 'Bag Filter — 100 µm (Washed)',
    shortLabel: 'Washed Bag 100 µm',
    baseUnit: 'pcs',
    packOptions: [{ id: 'pcs', label: 'Pieces (pcs)', shortLabel: 'pc', factor: 1 }],
  },
  {
    code: 'BAG_FILTER_150UM_WASHED',
    label: 'Bag Filter — 150 µm (Washed)',
    shortLabel: 'Washed Bag 150 µm',
    baseUnit: 'pcs',
    packOptions: [{ id: 'pcs', label: 'Pieces (pcs)', shortLabel: 'pc', factor: 1 }],
  },
];

const ITEM_SPEC_BY_CODE = new Map<string, StockTransferItemSpec>(
  STOCK_TRANSFER_ITEMS.map((spec) => [spec.code, spec]),
);

const PACK_FACTOR_BY_ID: Record<string, number> = {
  kg: 1,
  L: 1,
  l: 1,
  pcs: 1,
  pc: 1,
  drum_45kg: 45,
  drum_50kg: 50,
  pail_25kg: 25,
  sack_25kg: 25,
  carboy_20l: 20,
  drum_200l: 200,
};

export function getTransferItemSpec(code: string | null | undefined): StockTransferItemSpec | null {
  if (!code) return null;
  return ITEM_SPEC_BY_CODE.get(code.trim()) ?? null;
}

export function getTransferPackOptions(code: string | null | undefined): readonly TransferPackPreset[] {
  return getTransferItemSpec(code)?.packOptions ?? [];
}

export function convertTransferQtyToBase(
  amount: number,
  itemCode: string | null | undefined,
  packUnit: string | null | undefined,
): number {
  const spec = getTransferItemSpec(itemCode);
  const packId = (packUnit ?? '').trim();
  const matchedPreset = spec?.packOptions.find((p) => p.id === packId);
  const factor = matchedPreset?.factor ?? PACK_FACTOR_BY_ID[packId] ?? 1;
  return roundChemQty(amount * factor);
}

export interface StockTransferLineState {
  itemCode: StockTransferItemCode;
  quantity: string;
  packUnit: string;
}

export interface StockTransferFormState {
  destinationSite: string;
  items: StockTransferLineState[];
  vehicleOrPlate: string;
  driverOrCourier: string;
  referenceNo: string;
}

export const INITIAL_STOCK_TRANSFER_STATE: StockTransferFormState = {
  destinationSite: '',
  items: [{ itemCode: 'CHLORINE_GRAN', quantity: '', packUnit: 'kg' }],
  vehicleOrPlate: '',
  driverOrCourier: '',
  referenceNo: '',
};

function cleanStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : v != null && typeof v === 'number' ? String(v) : '';
}

function posNumOrNull(raw: unknown): number | null {
  if (raw == null) return null;
  const s = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? roundChemQty(n) : null;
}

function formatQtyNum(n: number): string {
  const rounded = roundChemQty(n);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(3).replace(/\.?0+$/, '');
}

function resolveTransferFormState(f?: Partial<StockTransferFormState> | null): StockTransferFormState {
  const rawItems = Array.isArray(f?.items) && f.items.length > 0 ? f.items : INITIAL_STOCK_TRANSFER_STATE.items;
  return {
    destinationSite: cleanStr(f?.destinationSite),
    items: rawItems.map((line) => {
      const spec = getTransferItemSpec(line?.itemCode) ?? STOCK_TRANSFER_ITEMS[0];
      const validPack = spec.packOptions.some((p) => p.id === line?.packUnit)
        ? line.packUnit
        : spec.baseUnit;
      return {
        itemCode: spec.code,
        quantity: typeof line?.quantity === 'string' ? line.quantity : cleanStr(line?.quantity),
        packUnit: validPack,
      };
    }),
    vehicleOrPlate: cleanStr(f?.vehicleOrPlate),
    driverOrCourier: cleanStr(f?.driverOrCourier),
    referenceNo: cleanStr(f?.referenceNo),
  };
}

export function hydrateStockTransferDetails(
  d: Record<string, unknown> | null | undefined,
): StockTransferFormState {
  if (!d || typeof d !== 'object') {
    return {
      ...INITIAL_STOCK_TRANSFER_STATE,
      items: INITIAL_STOCK_TRANSFER_STATE.items.map((row) => ({ ...row })),
    };
  }
  const rawItems = Array.isArray(d.items) ? d.items : [];
  const items: StockTransferLineState[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const spec = getTransferItemSpec(typeof obj.itemCode === 'string' ? obj.itemCode : null);
    if (!spec) continue;
    const rawPack = typeof obj.packUnit === 'string' ? obj.packUnit.trim() : spec.baseUnit;
    const packUnit = spec.packOptions.some((p) => p.id === rawPack) ? rawPack : spec.baseUnit;
    const qty = posNumOrNull(obj.quantity) ?? posNumOrNull(obj.baseQty);
    items.push({
      itemCode: spec.code,
      quantity: qty !== null ? formatQtyNum(qty) : cleanStr(obj.quantity),
      packUnit,
    });
  }
  if (items.length === 0) {
    items.push({ ...INITIAL_STOCK_TRANSFER_STATE.items[0] });
  }
  return {
    destinationSite: cleanStr(d.destinationSite),
    items,
    vehicleOrPlate: cleanStr(d.vehicleOrPlate),
    driverOrCourier: cleanStr(d.driverOrCourier),
    referenceNo: cleanStr(d.referenceNo),
  };
}

export interface BuiltStockTransferItemPayload {
  itemCode: StockTransferItemCode;
  itemLabel: string;
  quantity: number;
  packUnit: string;
  packLabel: string;
  baseQty: number;
  baseUnit: 'kg' | 'L' | 'pcs';
}

export function buildStockTransferPayload(
  state?: Partial<StockTransferFormState> | null,
): Record<string, unknown> {
  const resolved = resolveTransferFormState(state);
  const builtItems: BuiltStockTransferItemPayload[] = [];
  for (const line of resolved.items) {
    const qty = posNumOrNull(line.quantity);
    if (qty === null) continue;
    const spec = getTransferItemSpec(line.itemCode);
    if (!spec) continue;
    const pack = spec.packOptions.find((p) => p.id === line.packUnit) ?? spec.packOptions[0];
    const baseQty = convertTransferQtyToBase(qty, spec.code, pack.id);
    builtItems.push({
      itemCode: spec.code,
      itemLabel: spec.shortLabel,
      quantity: qty,
      packUnit: pack.id,
      packLabel: pack.shortLabel,
      baseQty,
      baseUnit: spec.baseUnit,
    });
  }

  return {
    destinationSite: resolved.destinationSite,
    items: builtItems,
    ...(resolved.vehicleOrPlate ? { vehicleOrPlate: resolved.vehicleOrPlate } : {}),
    ...(resolved.driverOrCourier ? { driverOrCourier: resolved.driverOrCourier } : {}),
    ...(resolved.referenceNo ? { referenceNo: resolved.referenceNo } : {}),
  };
}

export function validateStockTransfer(
  state?: Partial<StockTransferFormState> | null,
  sourceSite?: string | null,
): string | null {
  const resolved = resolveTransferFormState(state);
  if (!resolved.destinationSite) {
    return 'Enter or select a Destination Site (To) for the transfer.';
  }
  if (sourceSite !== undefined && sourceSite !== null && sourceSite.trim() !== '') {
    if (normalizeSiteToken(sourceSite) === normalizeSiteToken(resolved.destinationSite)) {
      return 'Destination Site must be different from the Source Site.';
    }
  }

  let positiveCount = 0;
  for (const line of resolved.items) {
    const raw = line.quantity.trim();
    if (!raw) continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) {
      const spec = getTransferItemSpec(line.itemCode);
      return `${spec?.shortLabel ?? 'Transfer item'} quantity must be greater than 0.`;
    }
    positiveCount += 1;
  }

  if (positiveCount === 0) {
    return 'Enter at least one consumable item with a positive transfer quantity.';
  }
  return null;
}

export function describeStockTransfer(
  d: Record<string, unknown> | null | undefined,
  sourceSite?: string | null,
): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  if (!d || typeof d !== 'object') return out;

  const dest = cleanStr(d.destinationSite);
  const src = cleanStr(sourceSite ?? d.sourceSite);
  if (src && dest) {
    out.push({ label: 'Route', value: `${src} → ${dest}` });
  } else if (dest) {
    out.push({ label: 'Destination Site', value: dest });
  }

  const rawItems = Array.isArray(d.items) ? d.items : [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const spec = getTransferItemSpec(typeof obj.itemCode === 'string' ? obj.itemCode : null);
    const label = spec?.shortLabel ?? cleanStr(obj.itemLabel) ?? 'Consumable';
    const baseUnit = spec?.baseUnit ?? cleanStr(obj.baseUnit);
    const packUnit = cleanStr(obj.packUnit) || baseUnit;
    const qty = posNumOrNull(obj.quantity);
    const baseQty =
      posNumOrNull(obj.baseQty) ??
      (qty !== null && spec ? convertTransferQtyToBase(qty, spec.code, packUnit) : qty);
    if (baseQty === null) continue;

    const packPreset = spec?.packOptions.find((p) => p.id === packUnit);
    const showPackBreakdown = packPreset && packPreset.factor > 1 && qty !== null;
    const value = showPackBreakdown
      ? `${formatQtyNum(baseQty)} ${baseUnit} (${formatQtyNum(qty)} × ${packPreset.shortLabel}${Math.abs(qty) === 1 ? '' : 's'})`
      : `${formatQtyNum(baseQty)} ${baseUnit}`;
    out.push({ label, value });
  }

  const vehicle = cleanStr(d.vehicleOrPlate);
  const driver = cleanStr(d.driverOrCourier);
  const ref = cleanStr(d.referenceNo);
  if (vehicle) out.push({ label: 'Vehicle / Plate', value: vehicle });
  if (driver) out.push({ label: 'Driver / Courier', value: driver });
  if (ref) out.push({ label: 'DR / Transfer Slip', value: ref });

  return out;
}
