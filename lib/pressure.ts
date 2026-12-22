import type { RealServiceAreaCode } from './site-topology.ts';

export const PRESSURE_AREAS: RealServiceAreaCode[] = ['BAR', 'LEG', 'DHP', 'PRR', 'PR2'];
export const DEFAULT_MIN_PSI = 5;
// Area codes are displayed exactly as stored (BAR, LEG, DHP, PRR, PR2); never rename or alias them in the UI.

export interface Reading {
  id: string;
  point: string;
  name: string;
  area: RealServiceAreaCode;
  date: string;
  time: string | null;
  psi: number;
  minimum: number;
}

export function pressureReading(a: {
  id: string; activity_date: string; activity_type: string; status: string; site_or_well: string | null;
  is_sample?: boolean | null; completed_at?: string | null; details?: unknown;
}): Reading | null {
  if (a.activity_type !== 'pressure_monitoring' || a.is_sample || !['verified','submitted'].includes(a.status)) return null;
  const d = a.details as Record<string, unknown> | null;
  const area = PRESSURE_AREAS.find(code => code === d?.pressureArea);
  if (!area || !a.site_or_well || typeof d?.pressurePointId !== 'string' ||
      typeof d.pressurePsi !== 'number' || !Number.isFinite(d.pressurePsi) || d.pressurePsi < 0 ||
      typeof d.minimumPsi !== 'number' || !(d.minimumPsi >= 1 && d.minimumPsi <= 60)) return null;
  return { id: a.id, point: d.pressurePointId, name: a.site_or_well, area, date: a.activity_date,
    time: a.completed_at ?? null, psi: d.pressurePsi, minimum: d.minimumPsi };
}

export function pressureStats(rows: Reading[]) {
  const low = rows.filter(r => r.psi < r.minimum).length;
  const min = rows.reduce<Reading | null>((m,r) => !m || r.psi < m.psi ? r : m, null);
  const avg = rows.length ? rows.reduce((sum,r) => sum + r.psi, 0) / rows.length : null;
  return { low, min, avg, count: rows.length };
}

export function byPoint(rows: Reading[]) {
  const groups = new Map<string, Reading[]>();
  for (const row of rows) {
    const list = groups.get(row.point) ?? [];
    list.push(row);
    groups.set(row.point, list);
  }
  return groups;
}

export interface FarEndPoint { id: string; name: string; area: string | null; minimum: number }
export type FarEndStatus = 'low' | 'missing';
export interface FarEndAlert { point: FarEndPoint; status: FarEndStatus; latest: Reading | null }

/** Far-end points whose latest reading today is below its minimum, or that have no reading today. */
export function farEndAlerts(points: FarEndPoint[], readings: Reading[], today: string): FarEndAlert[] {
  const latest = new Map<string, Reading>();
  for (const r of readings) {
    if (r.date !== today) continue;
    const prev = latest.get(r.point);
    if (!prev || (r.time ?? '') >= (prev.time ?? '')) latest.set(r.point, r);
  }
  const alerts: FarEndAlert[] = [];
  for (const point of points) {
    const reading = latest.get(point.id) ?? null;
    if (!reading) alerts.push({ point, status: 'missing', latest: null });
    else if (reading.psi < point.minimum) alerts.push({ point, status: 'low', latest: reading });
  }
  // Low pressure first, then lowest reading, then name.
  return alerts.sort((a, b) =>
    (a.status === b.status ? 0 : a.status === 'low' ? -1 : 1) ||
    (a.latest?.psi ?? 0) - (b.latest?.psi ?? 0) || a.point.name.localeCompare(b.point.name));
}
