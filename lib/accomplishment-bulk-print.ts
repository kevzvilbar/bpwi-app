import type { AccomplishmentReportRow } from './accomplishment-form.ts';
import { buildPrintDocumentTitle } from './print-document.ts';

export type BulkPrintPreset = 'today' | 'first_half' | 'second_half' | 'full_month';
export type BulkPrintSort = 'date_asc' | 'employee_asc';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Computes inclusive YYYY-MM-DD date boundaries for bulk-printing checked
 * accomplishment reports using UTC calendar math (safe across leap years).
 */
export function getBulkPrintPresetRange(today: string, preset: BulkPrintPreset): { from: string; to: string } {
  if (preset === 'today') {
    return { from: today, to: today };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  if (!m) {
    return { from: today, to: today };
  }
  const year = Number(m[1]);
  const month = Number(m[2]); // 1..12
  const dt = new Date(Date.UTC(year, month - 1, 1));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1) {
    return { from: today, to: today };
  }
  const ym = `${m[1]}-${m[2]}`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  if (preset === 'first_half') {
    return { from: `${ym}-01`, to: `${ym}-15` };
  }
  if (preset === 'second_half') {
    return { from: `${ym}-16`, to: `${ym}-${pad2(lastDay)}` };
  }
  return { from: `${ym}-01`, to: `${ym}-${pad2(lastDay)}` };
}

/**
 * Filters defensively to verified (`status === 'checked'`) non-sample
 * accomplishment reports and orders them deterministically for batch printing.
 */
export function sortCheckedAccomplishmentReports(
  reports: ReadonlyArray<AccomplishmentReportRow>,
  sortBy: BulkPrintSort,
): AccomplishmentReportRow[] {
  const checkedOnly = reports.filter((r) => r.status === 'checked' && !r.is_sample);
  return [...checkedOnly].sort((a, b) => {
    const nameA = (a.prepared_by_name || '').trim();
    const nameB = (b.prepared_by_name || '').trim();
    const nameCmp = nameA.localeCompare(nameB, 'en', { sensitivity: 'base' });
    const dateCmp = a.report_date.localeCompare(b.report_date);
    if (sortBy === 'employee_asc') {
      return nameCmp || dateCmp || a.id.localeCompare(b.id);
    }
    return dateCmp || nameCmp || a.id.localeCompare(b.id);
  });
}

/** Builds a sanitized PDF filename for a bulk batch of checked BPEMS-F-002 reports. */
export function buildBulkAccomplishmentFilename(opts: {
  fromDate: string;
  toDate: string;
  count: number;
  employeeName?: string | null;
}): string {
  const rangePart =
    opts.fromDate && opts.toDate
      ? opts.fromDate === opts.toDate
        ? opts.fromDate
        : `${opts.fromDate}_to_${opts.toDate}`
      : opts.fromDate || opts.toDate || null;
  const countPart = `${opts.count}_report${opts.count === 1 ? '' : 's'}`;
  return buildPrintDocumentTitle([
    'BPEMS-F-002',
    'Checked',
    opts.employeeName?.trim() || 'Batch',
    rangePart,
    countPart,
  ]);
}
