/**
 * Pure domain helpers for `production_meter_reading` field activities
 * (Wells & Treatment Plants feeding NWRB monthly extraction records).
 *
 * Intentionally free of `@/` path-alias imports so `node --test` executes it directly.
 */

export const PRODUCTION_METER_ACTIVITY_TYPE = 'production_meter_reading';

export interface ProductionMeterFormState {
  initialReadingM3: string;
  finalReadingM3: string;
  directConsumptionM3: string;
  meterSerialNo: string;
  readingMonth: string; // '1'..'12' or '' to derive from activity date
  readingYear: string; // 'YYYY' or '' to derive from activity date
  note: string;
}

export const INITIAL_PRODUCTION_METER_STATE: ProductionMeterFormState = {
  initialReadingM3: '',
  finalReadingM3: '',
  directConsumptionM3: '',
  meterSerialNo: '',
  readingMonth: '',
  readingYear: '',
  note: '',
};

function parseOptNonNegNum(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return null;
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return NaN;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

function numToStr(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const s = String(raw).trim();
  return s;
}

export function hydrateProductionMeterDetails(d: Record<string, unknown>): ProductionMeterFormState {
  return {
    initialReadingM3: numToStr(d.initialReadingM3),
    finalReadingM3: numToStr(d.finalReadingM3),
    directConsumptionM3: numToStr(d.directConsumptionM3),
    meterSerialNo: typeof d.meterSerialNo === 'string' ? d.meterSerialNo.trim() : '',
    readingMonth: numToStr(d.readingMonth),
    readingYear: numToStr(d.readingYear),
    note: typeof d.note === 'string' ? d.note.trim() : '',
  };
}

export function buildProductionMeterPayload(
  f?: Partial<ProductionMeterFormState> | null,
  activityDate?: string | null,
): Record<string, unknown> {
  const s = { ...INITIAL_PRODUCTION_METER_STATE, ...(f ?? {}) };
  const initNum = parseOptNonNegNum(s.initialReadingM3);
  const finNum = parseOptNonNegNum(s.finalReadingM3);
  const dirNum = parseOptNonNegNum(s.directConsumptionM3);

  const validInit = initNum !== null && !Number.isNaN(initNum) ? Math.round(initNum * 1000) / 1000 : null;
  const validFin = finNum !== null && !Number.isNaN(finNum) ? Math.round(finNum * 1000) / 1000 : null;
  const computed =
    validInit !== null && validFin !== null && validFin >= validInit
      ? Math.round((validFin - validInit) * 1000) / 1000
      : dirNum !== null && !Number.isNaN(dirNum)
        ? Math.round(dirNum * 1000) / 1000
        : null;

  const fallbackYear = activityDate && /^\d{4}/.test(activityDate) ? Number(activityDate.slice(0, 4)) : null;
  const fallbackMonth = activityDate && /^\d{4}-\d{2}/.test(activityDate) ? Number(activityDate.slice(5, 7)) : null;
  const parsedY = /^\d{4}$/.test(s.readingYear.trim()) ? Number(s.readingYear.trim()) : fallbackYear;
  const parsedM = /^\d{1,2}$/.test(s.readingMonth.trim()) ? Number(s.readingMonth.trim()) : fallbackMonth;

  return {
    initialReadingM3: validInit,
    finalReadingM3: validFin,
    directConsumptionM3: computed,
    meterSerialNo: s.meterSerialNo.trim() || null,
    readingYear: parsedY,
    readingMonth: parsedM && parsedM >= 1 && parsedM <= 12 ? parsedM : fallbackMonth,
    note: s.note.trim() || null,
  };
}

export function validateProductionMeterReading(
  f?: Partial<ProductionMeterFormState> | null,
  siteOrWell?: string | null,
): string | null {
  if (siteOrWell !== undefined) {
    const trimmedSite = (siteOrWell ?? '').trim();
    if (!trimmedSite) {
      return 'Select the Well or Treatment Plant where this production meter reading was taken.';
    }
    if (/^wakeboard\s+plant$/i.test(trimmedSite)) {
      return 'Wakeboard Plant uses well sources only — select Wakeboard Well 1 or Wakeboard Well 2.';
    }
  }
  const s = { ...INITIAL_PRODUCTION_METER_STATE, ...(f ?? {}) };
  const fin = parseOptNonNegNum(s.finalReadingM3);
  const init = parseOptNonNegNum(s.initialReadingM3);
  const direct = parseOptNonNegNum(s.directConsumptionM3);

  if (fin !== null && Number.isNaN(fin)) {
    return 'Final production meter reading must be a non-negative number (m³).';
  }
  if (init !== null && Number.isNaN(init)) {
    return 'Initial production meter reading must be a non-negative number (m³).';
  }
  if (direct !== null && Number.isNaN(direct)) {
    return 'Direct consumption volume must be a non-negative number (m³).';
  }
  if (fin === null && direct === null) {
    return 'Enter either the Production Meter Final Reading (m³) or the Period Consumption (m³).';
  }
  if (init !== null && fin !== null && fin < init) {
    return 'Final meter reading cannot be lower than the Initial reading (log a Meter Replacement in NWRB Extraction if replaced).';
  }
  if (s.readingMonth.trim()) {
    const m = Number(s.readingMonth.trim());
    if (!Number.isInteger(m) || m < 1 || m > 12) {
      return 'Reading month must be between 1 and 12.';
    }
  }
  if (s.readingYear.trim()) {
    const y = Number(s.readingYear.trim());
    if (!Number.isInteger(y) || y < 2000 || y > 2100) {
      return 'Reading year must be a 4-digit year (2000–2100).';
    }
  }
  return null;
}

export function describeProductionMeterReading(d: Record<string, unknown>): Array<{ label: string; value: string }> {
  const out: Array<{ label: string; value: string }> = [];
  const init = typeof d.initialReadingM3 === 'number' ? d.initialReadingM3 : null;
  const fin = typeof d.finalReadingM3 === 'number' ? d.finalReadingM3 : null;
  const cons = typeof d.directConsumptionM3 === 'number' ? d.directConsumptionM3 : null;

  if (fin !== null) {
    out.push({
      label: 'Production Meter (m³)',
      value: init !== null ? `${init.toLocaleString()} → ${fin.toLocaleString()} m³` : `${fin.toLocaleString()} m³`,
    });
  }
  if (cons !== null) {
    out.push({ label: 'Extraction Consumption', value: `${cons.toLocaleString()} m³` });
  }
  if (typeof d.meterSerialNo === 'string' && d.meterSerialNo.trim()) {
    out.push({ label: 'Meter Serial No.', value: d.meterSerialNo.trim() });
  }
  if (typeof d.readingYear === 'number' && typeof d.readingMonth === 'number') {
    out.push({
      label: 'NWRB Period Month',
      value: `${d.readingYear}-${String(d.readingMonth).padStart(2, '0')}`,
    });
  }
  if (typeof d.note === 'string' && d.note.trim()) {
    out.push({ label: 'Notes', value: d.note.trim() });
  }
  return out;
}

export function isNwrbMeterSite(siteName: string | null | undefined): boolean {
  if (!siteName) return false;
  if (/^wakeboard\s+plant$/i.test(siteName.trim())) return false;
  return /\b(well|plant|wtp|filtration)\b/i.test(siteName);
}
