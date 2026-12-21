/**
 * Pure location catalog, suggestion filtering, strict saved-location validation,
 * and split-per-location series expansion helpers for PM Planner.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

export interface PmLocationRow {
  id: string;
  name: string;
  sort_order: number;
  parent_id?: string | null;
  area_code?: string | null;
  site_type?: string | null;
  tank_type?: string | null;
  network_group?: string | null;
  inventory_site_name?: string | null;
  is_active?: boolean | null;
  notes?: string | null;
  pressure_min_psi?: number | null;
  max_active_gensets?: number | null;
}

export interface PmAreaWithSubSites {
  id: string;
  code: string;
  name: string | null;
  category: string;
  sub_sites?: string[] | null;
}

export interface PmLocationOption {
  id?: string;
  name: string;
  source: 'pm_locations' | 'station_sub_site' | 'both';
  stationCode?: string;
  parent_id?: string | null;
  area_code?: string | null;
  site_type?: string | null;
  tank_type?: string | null;
  network_group?: string | null;
  inventory_site_name?: string | null;
  is_active?: boolean | null;
  notes?: string | null;
  pressure_min_psi?: number | null;
  max_active_gensets?: number | null;
}

export function normalizeLocationKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function buildSavedLocationCatalog(
  pmLocations: PmLocationRow[],
  areas: PmAreaWithSubSites[],
): PmLocationOption[] {
  const byKey = new Map<string, PmLocationOption>();

  for (const row of pmLocations) {
    const cleaned = row.name.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = normalizeLocationKey(cleaned);
    if (!byKey.has(key)) {
      byKey.set(key, {
        id: row.id,
        name: cleaned,
        source: 'pm_locations',
        parent_id: row.parent_id ?? null,
        area_code: row.area_code ?? null,
        site_type: row.site_type ?? null,
        tank_type: row.tank_type ?? null,
        network_group: row.network_group ?? null,
        inventory_site_name: row.inventory_site_name ?? null,
        is_active: row.is_active ?? true,
        notes: row.notes ?? null,
        pressure_min_psi: row.pressure_min_psi ?? null,
        max_active_gensets: row.max_active_gensets ?? null,
      });
    }
  }

  for (const area of areas) {
    if (area.category !== 'station') continue;
    for (const sub of area.sub_sites ?? []) {
      const cleaned = sub.trim().replace(/\s+/g, ' ');
      if (!cleaned) continue;
      const key = normalizeLocationKey(cleaned);
      const existing = byKey.get(key);
      if (existing) {
        if (existing.source === 'pm_locations') {
          existing.source = 'both';
        }
        if (!existing.stationCode) {
          existing.stationCode = area.code;
        }
      } else {
        byKey.set(key, {
          name: cleaned,
          source: 'station_sub_site',
          stationCode: area.code,
        });
      }
    }
  }

  return Array.from(byKey.values());
}

export function filterLocationSuggestions(
  catalog: PmLocationOption[],
  query: string,
  selectedLocations: string[],
  limit = 12,
): PmLocationOption[] {
  const selectedKeys = new Set(selectedLocations.map(normalizeLocationKey));
  const available = catalog.filter((opt) => !selectedKeys.has(normalizeLocationKey(opt.name)));
  const q = normalizeLocationKey(query);
  if (!q) return available.slice(0, limit);

  const scored: Array<{ opt: PmLocationOption; tier: number }> = [];
  for (const opt of available) {
    const lowerName = opt.name.toLowerCase();
    const lowerCode = (opt.stationCode ?? '').toLowerCase();
    if (lowerName.startsWith(q)) {
      scored.push({ opt, tier: 0 });
    } else if (lowerName.includes(q)) {
      scored.push({ opt, tier: 1 });
    } else if (lowerCode && lowerCode.startsWith(q)) {
      scored.push({ opt, tier: 2 });
    }
  }

  scored.sort((a, b) => a.tier - b.tier || a.opt.name.localeCompare(b.opt.name));
  return scored.slice(0, limit).map((entry) => entry.opt);
}

export function resolveSavedLocation(
  catalog: PmLocationOption[],
  rawInput: string,
): PmLocationOption | null {
  const key = normalizeLocationKey(rawInput);
  if (!key) return null;
  return catalog.find((opt) => normalizeLocationKey(opt.name) === key) ?? null;
}

export function validateSingleSavedLocation(
  rawValue: string,
  catalog: PmLocationOption[],
  opts?: { legacyAllowed?: string[]; canManage?: boolean },
): { ok: true; value: string } | { ok: false; error: string } {
  const cleaned = rawValue.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return {
      ok: false,
      error: 'Well / Pump / Site is required. Select a location from Saved PM Locations.',
    };
  }
  const saved = resolveSavedLocation(catalog, cleaned);
  if (saved) {
    return { ok: true, value: saved.name };
  }
  const key = normalizeLocationKey(cleaned);
  if ((opts?.legacyAllowed ?? []).some((leg) => normalizeLocationKey(leg) === key)) {
    return { ok: true, value: cleaned };
  }
  return {
    ok: false,
    error: opts?.canManage
      ? `"${cleaned}" is not in Saved PM Locations. Pick a saved location or click "+ Add" to save it first.`
      : `"${cleaned}" is not in Saved PM Locations. Pick a saved location from the list.`,
  };
}

export function matchAccountPhaseLocation(
  catalog: PmLocationOption[],
  projectCode: string,
  phaseCode: string,
): PmLocationOption | null {
  const proj = projectCode.trim();
  const phase = phaseCode.trim();
  if (!phase) return null;

  const phaseNum = /^\d+$/.test(phase) ? String(Number(phase)) : phase;
  const rawCandidates = [
    ...(proj ? [`${proj} Phase ${phaseNum}`, `${proj} Phase ${phase}`] : []),
    `Phase ${phaseNum}`,
    `Phase ${phase}`,
  ];

  const seen = new Set<string>();
  for (const candidate of rawCandidates) {
    const k = normalizeLocationKey(candidate);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const match = resolveSavedLocation(catalog, candidate);
    if (match) return match;
  }
  return null;
}

export function validateSelectedLocations(
  selectedLocations: string[],
  catalog: PmLocationOption[],
  pendingInput: string,
  legacyExisting: string[] = [],
): { ok: true; locations: string[] } | { ok: false; error: string } {
  const legacyKeys = new Set(legacyExisting.map(normalizeLocationKey));
  const result: string[] = [];
  const seen = new Set<string>();

  for (const raw of selectedLocations) {
    const cleaned = raw.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = normalizeLocationKey(cleaned);
    const saved = resolveSavedLocation(catalog, cleaned);
    if (saved) {
      const savedKey = normalizeLocationKey(saved.name);
      if (!seen.has(savedKey)) {
        seen.add(savedKey);
        result.push(saved.name);
      }
      continue;
    }
    if (legacyKeys.has(key)) {
      if (!seen.has(key)) {
        seen.add(key);
        result.push(cleaned);
      }
      continue;
    }
    return {
      ok: false,
      error: `"${cleaned}" is not a saved area/site. Pick a saved suggestion or add it in Manage list / Settings first.`,
    };
  }

  const pendingCleaned = pendingInput.trim().replace(/\s+/g, ' ');
  if (pendingCleaned) {
    const pendingSaved = resolveSavedLocation(catalog, pendingCleaned);
    if (!pendingSaved) {
      return {
        ok: false,
        error: `"${pendingCleaned}" is not a saved area/site. Pick a saved suggestion or add it in Manage list / Settings first.`,
      };
    }
    const pendingKey = normalizeLocationKey(pendingSaved.name);
    if (!seen.has(pendingKey)) {
      seen.add(pendingKey);
      result.push(pendingSaved.name);
    }
  }

  return { ok: true, locations: result };
}

export function expandPmTaskGroups(locations: string[], splitPerLocation: boolean): string[][] {
  if (splitPerLocation && locations.length > 1) {
    return locations.map((loc) => [loc]);
  }
  return [locations];
}

/**
 * Generates a series prefix WITHOUT hyphens because `PmPlanner.executeRemove`
 * extracts `legacy_key.split('-')[0]` to target a single independent series.
 */
export function buildPmSeriesPrefix(
  timestampBase36: string,
  locIdx: number,
  totalLocGroups: number,
): string {
  return totalLocGroups > 1 ? `S${timestampBase36}L${locIdx}` : `S${timestampBase36}`;
}

export function isMissingPmLocationsTableError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = err.message ?? '';
  return /pm_locations.*does not exist|could not find the table.*pm_locations/i.test(msg);
}

export const PM_LOCATION_COLUMNS =
  'id, name, sort_order, parent_id, area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes, max_active_gensets';
export const PM_LOCATION_COLUMNS_WITH_ORG =
  'id, organization_id, name, sort_order, parent_id, area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes, max_active_gensets';
export const PM_LOCATION_COLUMNS_053 =
  'id, name, sort_order, parent_id, area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes';
export const PM_LOCATION_COLUMNS_WITH_ORG_053 =
  'id, organization_id, name, sort_order, parent_id, area_code, site_type, tank_type, network_group, inventory_site_name, is_active, notes';
export const PM_LOCATION_COLUMNS_050 =
  'id, name, sort_order, area_code, site_type, tank_type, network_group, inventory_site_name, is_active';
export const PM_LOCATION_COLUMNS_WITH_ORG_050 =
  'id, organization_id, name, sort_order, area_code, site_type, tank_type, network_group, inventory_site_name, is_active';
export const PM_LOCATION_COLUMNS_LEGACY = 'id, name, sort_order';
export const PM_LOCATION_COLUMNS_WITH_ORG_LEGACY = 'id, organization_id, name, sort_order';

export function isMissingPmLocationCapacityError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const msg = err.message ?? '';
  return /max_active_gensets.*(?:does not exist|schema cache)/i.test(msg);
}

export function isMissingPmLocationHierarchyError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const msg = err.message ?? '';
  return /(?:parent_id|notes).*(?:does not exist|schema cache)/i.test(msg);
}

export function isMissingPmLocationMetadataError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  if (err.code === '42703' || err.code === 'PGRST204') return true;
  const msg = err.message ?? '';
  return /(?:max_active_gensets|parent_id|notes|area_code|site_type|tank_type|network_group|inventory_site_name|is_active).*(?:does not exist|schema cache)/i.test(msg);
}

interface PmLocationSelectQuery {
  select: (cols: string) => {
    order: (col: string) => {
      order: (col: string) => PromiseLike<{
        data: PmLocationRow[] | null;
        error: { code?: string; message: string } | null;
      }>;
    };
  };
}

/** Loads `pm_locations` with 055 capacity, 053 hierarchy, and 050 topology metadata columns, falling back on older DBs. */
export async function fetchPmLocations(
  client: { from: (table: 'pm_locations') => unknown },
  opts?: { includeOrganizationId?: boolean },
): Promise<{
  data: PmLocationRow[] | null;
  error: { code?: string; message: string } | null;
}> {
  const fromLocations = () => client.from('pm_locations') as PmLocationSelectQuery;
  const primaryCols = opts?.includeOrganizationId
    ? PM_LOCATION_COLUMNS_WITH_ORG
    : PM_LOCATION_COLUMNS;
  let primary = await fromLocations()
    .select(primaryCols + ', pressure_min_psi')
    .order('sort_order')
    .order('name');
  if (primary.error && /pressure_min_psi/i.test(primary.error.message ?? '')) {
    primary = await fromLocations().select(primaryCols).order('sort_order').order('name');
  }
  if (!primary.error || !isMissingPmLocationMetadataError(primary.error)) {
    return primary;
  }

  if (isMissingPmLocationCapacityError(primary.error) || primary.error.code === '42703' || primary.error.code === 'PGRST204') {
    const cols053 = opts?.includeOrganizationId
      ? PM_LOCATION_COLUMNS_WITH_ORG_053
      : PM_LOCATION_COLUMNS_053;
    const res053 = await fromLocations()
      .select(cols053)
      .order('sort_order')
      .order('name');
    if (!res053.error || !isMissingPmLocationMetadataError(res053.error)) {
      return res053;
    }
    if (isMissingPmLocationHierarchyError(res053.error) || res053.error.code === '42703' || res053.error.code === 'PGRST204') {
      const midCols = opts?.includeOrganizationId
        ? PM_LOCATION_COLUMNS_WITH_ORG_050
        : PM_LOCATION_COLUMNS_050;
      const mid = await fromLocations()
        .select(midCols)
        .order('sort_order')
        .order('name');
      if (!mid.error || !isMissingPmLocationMetadataError(mid.error)) {
        return mid;
      }
    }
  }

  const legacyCols = opts?.includeOrganizationId
    ? PM_LOCATION_COLUMNS_WITH_ORG_LEGACY
    : PM_LOCATION_COLUMNS_LEGACY;
  return fromLocations()
    .select(legacyCols)
    .order('sort_order')
    .order('name');
}

export interface PmLocationInsertPayload {
  organization_id: string;
  name: string;
  sort_order: number;
  parent_id?: string | null;
  area_code?: string | null;
  site_type?: string | null;
  tank_type?: string | null;
  network_group?: string | null;
  is_active?: boolean;
  notes?: string | null;
  pressure_min_psi?: number | null;
  max_active_gensets?: number | null;
}

interface PmLocationInsertQuery {
  insert: (payload: Record<string, unknown>) => {
    select: (cols: string) => {
      single: () => PromiseLike<{
        data: PmLocationRow | null;
        error: { code?: string; message: string } | null;
      }>;
    };
  };
}

/** Inserts a `pm_locations` row with 055/053/050 topology metadata, falling back gracefully on older DBs. */
export async function insertPmLocationWithFallback(
  client: { from: (table: 'pm_locations') => unknown },
  payload: PmLocationInsertPayload,
): Promise<{
  data: PmLocationRow | null;
  error: { code?: string; message: string } | null;
}> {
  const fromLocations = () => client.from('pm_locations') as PmLocationInsertQuery;
  const primary = await fromLocations()
    .insert({ ...payload })
    .select(PM_LOCATION_COLUMNS)
    .single();
  if (!primary.error || !isMissingPmLocationMetadataError(primary.error)) {
    return primary;
  }

  if (isMissingPmLocationCapacityError(primary.error) || primary.error.code === '42703' || primary.error.code === 'PGRST204') {
    const res053 = await fromLocations()
      .insert({
        organization_id: payload.organization_id,
        name: payload.name,
        sort_order: payload.sort_order,
        parent_id: payload.parent_id ?? null,
        area_code: payload.area_code ?? null,
        site_type: payload.site_type ?? null,
        tank_type: payload.tank_type ?? null,
        network_group: payload.network_group ?? null,
        is_active: payload.is_active ?? true,
        notes: payload.notes ?? null,
      })
      .select(PM_LOCATION_COLUMNS_053)
      .single();
    if (!res053.error || !isMissingPmLocationMetadataError(res053.error)) {
      return res053;
    }
    if (isMissingPmLocationHierarchyError(res053.error) || res053.error.code === '42703' || res053.error.code === 'PGRST204') {
      const mid = await fromLocations()
        .insert({
          organization_id: payload.organization_id,
          name: payload.name,
          sort_order: payload.sort_order,
          area_code: payload.area_code ?? null,
          site_type: payload.site_type ?? null,
          tank_type: payload.tank_type ?? null,
          network_group: payload.network_group ?? null,
          is_active: payload.is_active ?? true,
        })
        .select(PM_LOCATION_COLUMNS_050)
        .single();
      if (!mid.error || !isMissingPmLocationMetadataError(mid.error)) {
        return mid;
      }
    }
  }

  return fromLocations()
    .insert({
      organization_id: payload.organization_id,
      name: payload.name,
      sort_order: payload.sort_order,
    })
    .select(PM_LOCATION_COLUMNS_LEGACY)
    .single();
}
