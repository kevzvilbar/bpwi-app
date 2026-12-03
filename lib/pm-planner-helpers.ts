import { resolvePmCreditedOperators } from './pm-credit.ts';
import type { PmRecurrenceConfig } from './pm-recurrence.ts';

export const PM_PRESETS: Record<string, { label: string; short: string; color: string }> = {
  FLUSH: { label: 'Line Flushing', short: 'Flushing', color: '#0284c7' },
  TANK: { label: 'Tank Cleaning', short: 'Tank Cleaning', color: '#0d9488' },
  PULL: { label: 'Deep Well Pump & Motor Pull-out', short: 'Pull-out', color: '#db2777' },
  THERM: { label: 'Thermal Scanning', short: 'Thermal Scan', color: '#ea580c' },
  LEVEL: { label: 'Water Level Monitoring', short: 'SWL&PWL', color: '#ca8a04' },
  GENSET: { label: 'Genset Monitoring', short: 'Genset PMS', color: '#b45309' },
};

const PM_CUSTOM_PALETTE = ['#7c3aed', '#4f46e5', '#059669', '#be185d', '#0369a1'];

export function pmActivityColor(type: string, title?: string) {
  if (PM_PRESETS[type]) return PM_PRESETS[type].color;
  if (/mmf|backwash/i.test(type) || /mmf|backwash/i.test(title ?? '')) return '#7c3aed';
  let h = 0;
  for (let i = 0; i < type.length; i++) h = (h * 31 + type.charCodeAt(i)) >>> 0;
  return PM_CUSTOM_PALETTE[h % PM_CUSTOM_PALETTE.length];
}

export function addPmDays(d: string, n: number) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export function addPmMonths(d: string, n: number) {
  const [y, m, day] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const max = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, max));
  return t.toISOString().slice(0, 10);
}

export function diffPmDays(a: string, b: string) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

export function formatPmDayHeading(date: string) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'));
}

export function formatPmShortDay(date: string) {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(date + 'T00:00:00Z'));
}

export type PmTask = {
  id: string;
  legacy_key: string | null;
  activity_type: string;
  title: string;
  locations: string[];
  asset: string | null;
  assigned_operator_ids: string[];
  completed_by_operator_ids?: string[];
  scheduled_date: string;
  status: 'planned' | 'done' | 'postponed';
  completed_at: string | null;
  remarks: string | null;
};

export type PmOp = { id: string; full_name: string; phone_number: string | null };

export type PmActivityType = {
  id?: string;
  code: string;
  label: string;
  short_label: string;
  color: string;
  sort_order: number;
};

export type PmActivityChip = {
  type: string;
  label: string;
  short: string;
  color: string;
  count: number;
  sort: number;
};

export type PmDraft = {
  id?: string;
  legacy_key?: string | null;
  typeKey: string;
  custom: string;
  locations: string[];
  locationQuery: string;
  splitLocations: boolean;
  originalLocations?: string[];
  asset: string;
  assignees: string[];
  completedBy: string[];
  date: string;
  status: PmTask['status'];
  remarks: string;
  recurrence: PmRecurrenceConfig;
};

export type PmConfirmDelete = {
  scope: 'one' | 'series' | 'following';
  target?: { id: string; legacy_key: string | null; date: string };
};

export function buildPmCalendarIcs(tasks: PmTask[], opBy: Map<string, PmOp>): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BP Waterworks//PM Calendar//EN'];
  for (const t of tasks) {
    const dt = t.scheduled_date.replace(/-/g, '');
    const nextDt = addPmDays(t.scheduled_date, 1).replace(/-/g, '');
    const crew = t.assigned_operator_ids.map((id) => opBy.get(id)?.full_name).filter(Boolean).join(', ');
    const credited =
      t.status === 'done'
        ? resolvePmCreditedOperators(t).map((id) => opBy.get(id)?.full_name).filter(Boolean).join(', ')
        : '';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${t.id}@bpwi`,
      `DTSTART;VALUE=DATE:${dt}`,
      `DTEND;VALUE=DATE:${nextDt}`,
      `SUMMARY:${t.title}${t.locations.length ? ' - ' + t.locations.join(', ') : ''}`,
      `DESCRIPTION:${[
        crew ? 'Planned: ' + crew : '',
        credited && credited !== crew ? 'Performed by: ' + credited : '',
        t.asset ? 'Asset: ' + t.asset : '',
        t.remarks ?? '',
      ]
        .filter(Boolean)
        .join(' | ')}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
