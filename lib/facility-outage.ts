/**
 * Pumphouse / Plant shutdown & restoration events.
 * Logged as an ordinary field activity (`facility_outage`); the facility's current state is derived
 * from the latest event per site, so no extra table is needed.
 */

export const FACILITY_OUTAGE_ACTIVITY_TYPE = 'facility_outage';

export type FacilityOutageEvent = 'shutdown' | 'restoration';
export type FacilityOutageCause = 'grid_outage' | 'on_genset' | 'back_to_grid' | 'other';

export const FACILITY_OUTAGE_EVENTS: ReadonlyArray<{ id: FacilityOutageEvent; label: string }> = [
  { id: 'shutdown', label: 'Shutdown' },
  { id: 'restoration', label: 'Restoration' },
];

export const FACILITY_OUTAGE_CAUSES: Readonly<
  Record<FacilityOutageEvent, ReadonlyArray<{ id: FacilityOutageCause; label: string }>>
> = {
  shutdown: [
    { id: 'grid_outage', label: 'Grid power outage' },
    { id: 'other', label: 'Others (specify)' },
  ],
  restoration: [
    { id: 'on_genset', label: 'Online under genset' },
    { id: 'back_to_grid', label: 'Power changed back to grid' },
    { id: 'other', label: 'Others (specify)' },
  ],
};

export function defaultCauseFor(event: FacilityOutageEvent): FacilityOutageCause {
  return FACILITY_OUTAGE_CAUSES[event][0].id;
}

export function isValidCause(event: FacilityOutageEvent, cause: string): cause is FacilityOutageCause {
  return FACILITY_OUTAGE_CAUSES[event].some((c) => c.id === cause);
}

export function causeLabel(cause: string | null | undefined): string {
  const all = [...FACILITY_OUTAGE_CAUSES.shutdown, ...FACILITY_OUTAGE_CAUSES.restoration];
  return all.find((c) => c.id === cause)?.label ?? '';
}

export function validateFacilityOutage(d: {
  outageEvent: FacilityOutageEvent;
  outageCause: string;
  outageCauseOther: string;
}): string | null {
  if (!isValidCause(d.outageEvent, d.outageCause)) return 'Please choose the cause.';
  if (d.outageCause === 'other' && !d.outageCauseOther.trim()) {
    return 'Please specify the cause (for example: sump pump clogged, needs declogging).';
  }
  return null;
}

export function buildFacilityOutagePayload(d: {
  outageEvent: FacilityOutageEvent;
  outageCause: string;
  outageCauseOther: string;
}): Record<string, unknown> {
  return {
    outageEvent: d.outageEvent,
    outageCause: d.outageCause,
    outageCauseOther: d.outageCause === 'other' ? d.outageCauseOther.trim() : null,
  };
}

/** Short text for the cause, e.g. "Others: raw pump clogged – needs declogging". */
export function describeCause(details: Record<string, unknown>): string {
  const cause = typeof details.outageCause === 'string' ? details.outageCause : '';
  const other = typeof details.outageCauseOther === 'string' ? details.outageCauseOther.trim() : '';
  if (cause === 'other') return other ? `Others: ${other}` : 'Others';
  return causeLabel(cause);
}

export type FacilityPowerState = 'shutdown' | 'on_genset' | 'on_grid' | 'restored';

export interface FacilityStatus {
  site: string;
  state: FacilityPowerState;
  cause: string;
  /** ISO time of the latest event. */
  since: string;
  activityId: string;
}

interface OutageActivityLike {
  id: string;
  activity_type: string;
  activity_date: string;
  site_or_well: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  is_sample?: boolean;
  details: Record<string, unknown>;
}

function eventTime(a: OutageActivityLike): string {
  return a.completed_at ?? a.started_at ?? a.created_at;
}

/** Instant of an event in ms. Compared as numbers: ISO strings with different offsets/precision do not sort reliably. */
function eventMs(a: OutageActivityLike): number {
  const ms = Date.parse(eventTime(a));
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Identity of a facility across events. Site names are free text from different logs (or renamed since), so
 * "Pavia Plant", "pavia plant " and "Pavia  Plant" must be the same facility, otherwise an old shutdown stays
 * flagged after the plant was restored under a slightly different spelling.
 */
function siteKey(site: string): string {
  return site.trim().replace(/\s+/g, ' ').toLowerCase();
}

function stateOf(details: Record<string, unknown>): FacilityPowerState {
  if (details.outageEvent === 'shutdown') return 'shutdown';
  if (details.outageCause === 'on_genset') return 'on_genset';
  if (details.outageCause === 'back_to_grid') return 'on_grid';
  return 'restored';
}

/** Latest outage event per site. Sorted: shutdowns first, then genset, then everything normal. */
export function deriveFacilityStatuses(acts: readonly OutageActivityLike[]): FacilityStatus[] {
  const latest = new Map<string, OutageActivityLike>();
  for (const a of acts) {
    if (a.activity_type !== FACILITY_OUTAGE_ACTIVITY_TYPE || a.is_sample) continue;
    const site = (a.site_or_well ?? '').trim().replace(/\s+/g, ' ');
    if (!site) continue;
    const key = siteKey(site);
    const prev = latest.get(key);
    if (!prev || eventMs(a) > eventMs(prev)) latest.set(key, a);
  }
  const rank: Record<FacilityPowerState, number> = { shutdown: 0, on_genset: 1, restored: 2, on_grid: 3 };
  return [...latest.values()]
    .map((a) => ({
      // Show the spelling of the latest event, with whitespace tidied
      site: (a.site_or_well ?? '').trim().replace(/\s+/g, ' '),
      state: stateOf(a.details ?? {}),
      cause: describeCause(a.details ?? {}),
      since: eventTime(a),
      activityId: a.id,
    }))
    .sort((x, y) => rank[x.state] - rank[y.state] || x.site.localeCompare(y.site));
}

/** Facilities that are not running normally on grid power (shut down or on genset). */
export function facilitiesNeedingAttention(statuses: readonly FacilityStatus[]): FacilityStatus[] {
  return statuses.filter((s) => s.state === 'shutdown' || s.state === 'on_genset');
}

export function formatElapsed(fromIso: string, nowMs: number): string {
  const mins = Math.max(0, Math.round((nowMs - new Date(fromIso).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 48) return `${h} h ${mins % 60} min`;
  return `${Math.floor(h / 24)} d`;
}
