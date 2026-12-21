/**
 * Canonical BPWI Service Areas, Plants, Wells, Tanks, Sedimentation Basins,
 * Subdivision Zones, 3-character customer account prefix matching, and
 * activity-aligned location filtering.
 *
 * Intentionally uses zero `@/` imports so Node's native test runner executes it directly.
 */

export type RealServiceAreaCode = 'BAR' | 'PRR' | 'PR2' | 'DHP' | 'LEG';
export type ServiceAreaCode = RealServiceAreaCode;
export type NetworkGroup = 'bar_pr2_prr_dhp' | 'leganes';
export type SiteType =
  | 'plant'
  | 'well'
  | 'pumphouse'
  | 'tank'
  | 'sedimentation'
  | 'bulk_meter'
  | 'zone'
  | 'yard'
  | 'other';
export type TankType = 'ewt' | 'ground' | 'water_tank' | 'sedimentation' | 'none';

export interface SiteMetadata {
  areaCode: RealServiceAreaCode | null;
  siteType: SiteType;
  tankType: TankType;
  networkGroup: NetworkGroup | null;
  inventorySiteName: string | null;
  isActive: boolean;
  parentId: string | null;
  notes: string | null;
}

export interface SiteCatalogEntry {
  id?: string | null;
  name: string;
  parent_id?: string | null;
  area_code?: string | null;
  site_type?: string | null;
  tank_type?: string | null;
  network_group?: string | null;
  inventory_site_name?: string | null;
  is_active?: boolean | null;
  notes?: string | null;
}

export interface NetworkGroupDef {
  id: NetworkGroup;
  label: string;
  subtitle: string;
  areaCodes: readonly RealServiceAreaCode[];
}

export const NETWORK_GROUPS: Record<NetworkGroup, NetworkGroupDef> = {
  bar_pr2_prr_dhp: {
    id: 'bar_pr2_prr_dhp',
    label: 'Network A — Interconnected',
    subtitle: 'BAR · PRR · PR2 · DHP',
    areaCodes: ['BAR', 'PRR', 'PR2', 'DHP'],
  },
  leganes: {
    id: 'leganes',
    label: 'Network B — Standalone',
    subtitle: 'LEG · Bulk-water supplied',
    areaCodes: ['LEG'],
  },
};

export interface ServiceAreaDef {
  code: RealServiceAreaCode;
  name: string;
  subUnitLabel: 'Phase' | 'Village' | 'Site';
  subUnits: readonly string[];
  networkGroup: NetworkGroup;
}

export const SERVICE_AREAS: Record<RealServiceAreaCode, ServiceAreaDef> = {
  BAR: {
    code: 'BAR',
    name: 'Sta. Barbara Resort and Residences',
    subUnitLabel: 'Phase',
    subUnits: ['BAR Phase 1', 'BAR Phase 2', 'BAR Phase 3', 'BAR Phase 4'],
    networkGroup: 'bar_pr2_prr_dhp',
  },
  PRR: {
    code: 'PRR',
    name: 'Pavia Resort and Residences',
    subUnitLabel: 'Village',
    subUnits: ['PRR Village 1', 'PRR Village 2', 'PRR Village 3', 'PRR Village 4'],
    networkGroup: 'bar_pr2_prr_dhp',
  },
  PR2: {
    code: 'PR2',
    name: 'Pavia Resort and Residences 2',
    subUnitLabel: 'Phase',
    subUnits: ['PR2 Phase 1', 'PR2 Phase 2', 'PR2 Phase 3'],
    networkGroup: 'bar_pr2_prr_dhp',
  },
  DHP: {
    code: 'DHP',
    name: 'Deca Homes Pavia',
    subUnitLabel: 'Phase',
    subUnits: ['DHP Phase 1', 'DHP Phase 2'],
    networkGroup: 'bar_pr2_prr_dhp',
  },
  LEG: {
    code: 'LEG',
    name: 'Deca Homes Leganes',
    subUnitLabel: 'Site',
    subUnits: ['LEG Site 1', 'LEG Site 2', 'LEG Site 3', 'LEG Site 4', 'LEG Site 5'],
    networkGroup: 'leganes',
  },
};

export const WAKEBOARD_FILTER_UNITS = [
  'Zeomedia Filter 1',
  'Zeomedia Filter 2',
  'Zeomedia Filter 3',
  'Zeomedia Filter 4',
] as const;

const VALID_AREA_CODES = new Set<string>(['BAR', 'PRR', 'PR2', 'DHP', 'LEG']);
const VALID_SITE_TYPES = new Set<string>([
  'plant',
  'well',
  'pumphouse',
  'tank',
  'sedimentation',
  'bulk_meter',
  'zone',
  'yard',
  'other',
]);
const VALID_TANK_TYPES = new Set<string>(['ewt', 'ground', 'water_tank', 'sedimentation', 'none']);

const DEFAULT_INACTIVE_NAMES = new Set<string>([
  'leg well 2',
  'prr well 2',
  'prr well 3',
  'prr well 4',
  'prr wells 2-4 pumphouse',
  'prr wells 2–4 pumphouse',
  'dhp court pumphouse',
]);

function norm(raw: string | null | undefined): string {
  return (raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isWakeboardPlantSite(siteOrWell: string | null | undefined): boolean {
  return norm(siteOrWell) === 'wakeboard plant';
}

export function isWakeboardSubAsset(siteOrWell: string | null | undefined): boolean {
  const n = norm(siteOrWell);
  return n === 'wakeboard well 1' || n === 'wakeboard well 2' || n === 'wakeboard channel';
}

export function isPaviaPlantSubAsset(siteOrWell: string | null | undefined): boolean {
  return /^pavia plant (?:floc tank|clarifier|settling tank|product tank)\b/.test(norm(siteOrWell));
}

function isPlantName(n: string): boolean {
  return n.includes('pavia plant') || n.startsWith('wakeboard');
}

function inferAreaCode(name: string): RealServiceAreaCode | null {
  const n = norm(name);
  if (!n || isPlantName(n)) return null;
  if (/\bbar\b|sta\.?\s*barbara/.test(n)) return 'BAR';
  if (/\bpr2\b/.test(n)) return 'PR2';
  if (/\bprr\b/.test(n)) return 'PRR';
  if (/\bdhp\b/.test(n)) return 'DHP';
  if (/\bleg\b|leganes/.test(n)) return 'LEG';
  return null;
}

/**
 * Resolves explicit DB metadata for a saved location, falling back cleanly for legacy/test names
 * such as `"Well 1 BAR"`, `"Well 1 PRR"`, `"BAR Phase 2"`, or `"Wakeboard Well 1"`.
 * Treatment plants intentionally resolve to `areaCode: null` (legacy `'PLANT'` strings normalize to `null`).
 */
export function resolveSiteMetadata(entry: SiteCatalogEntry): SiteMetadata {
  const name = entry.name;
  const n = norm(name);

  const upperExplicit = entry.area_code ? entry.area_code.trim().toUpperCase() : '';
  const explicitArea =
    upperExplicit && upperExplicit !== 'PLANT' && VALID_AREA_CODES.has(upperExplicit)
      ? (upperExplicit as RealServiceAreaCode)
      : null;
  const areaCode = upperExplicit === 'PLANT' ? null : (explicitArea ?? inferAreaCode(name));

  const explicitSiteType =
    entry.site_type && VALID_SITE_TYPES.has(entry.site_type) && entry.site_type !== 'other'
      ? (entry.site_type as SiteType)
      : null;

  let inferredType: SiteType = 'other';
  let inferredTankType: TankType = 'none';
  let inferredInventorySite: string | null = null;

  if (n === 'pavia plant' || n === 'wakeboard plant') {
    inferredType = 'plant';
  } else if (isPaviaPlantSubAsset(n)) {
    if (/\bproduct\s*tank\b/.test(n)) {
      inferredType = 'tank';
      inferredTankType = 'water_tank';
    } else {
      inferredType = 'sedimentation';
      inferredTankType = 'sedimentation';
    }
    inferredInventorySite = 'Pavia Plant';
  } else if (n === 'wakeboard channel') {
    inferredType = 'sedimentation';
    inferredTankType = 'sedimentation';
    inferredInventorySite = 'Wakeboard Plant';
  } else if (n === 'wakeboard well 1' || n === 'wakeboard well 2') {
    inferredType = 'well';
    inferredInventorySite = 'Wakeboard Plant';
  } else if (/\bpumphouse\b/.test(n) || n === 'dhp entrance') {
    inferredType = 'pumphouse';
    if (n === 'dhp entrance') inferredTankType = 'ground';
  } else if (n === 'dhp court') {
    inferredType = 'yard';
    inferredTankType = 'ground';
  } else if (/\bwater\s*tank\b/.test(n)) {
    inferredType = 'tank';
    inferredTankType = 'water_tank';
  } else if (/\btank\b|\bewt\b/.test(n)) {
    inferredType = 'tank';
    if (areaCode === 'DHP' || areaCode === 'PRR' || /\bground\b/.test(n)) {
      inferredTankType = 'ground';
    } else if (areaCode === 'BAR' || areaCode === 'PR2' || areaCode === 'LEG' || /\bewt\b/.test(n)) {
      inferredTankType = 'ewt';
    }
  } else if (/\bbulk\b/.test(n)) {
    inferredType = 'bulk_meter';
  } else if (/\bwell\b/.test(n)) {
    inferredType = 'well';
    if (areaCode === 'PRR') inferredTankType = 'ground';
    else if (areaCode === 'BAR' || areaCode === 'PR2') inferredTankType = 'ewt';
  } else if (/\b(?:phase|village|site)\b/.test(n)) {
    inferredType = 'zone';
  }

  const siteType = explicitSiteType ?? inferredType;
  const explicitTankType =
    entry.tank_type && VALID_TANK_TYPES.has(entry.tank_type) && entry.tank_type !== 'none'
      ? (entry.tank_type as TankType)
      : null;
  const tankType = explicitTankType ?? inferredTankType;

  const networkGroup: NetworkGroup | null =
    entry.network_group === 'leganes' || entry.network_group === 'bar_pr2_prr_dhp'
      ? entry.network_group
      : areaCode === 'LEG'
        ? 'leganes'
        : areaCode || isPlantName(n)
          ? 'bar_pr2_prr_dhp'
          : null;

  const inventorySiteName = entry.inventory_site_name?.trim() || inferredInventorySite;
  const isActive =
    entry.is_active !== undefined && entry.is_active !== null
      ? Boolean(entry.is_active)
      : !DEFAULT_INACTIVE_NAMES.has(n);

  return {
    areaCode,
    siteType,
    tankType,
    networkGroup,
    inventorySiteName,
    isActive,
    parentId: entry.parent_id ?? null,
    notes: entry.notes ?? null,
  };
}

/**
 * Matches only the first 3 alphanumeric characters of a customer account number
 * (`BAR`, `PRR`, `PR2`, `DHP`, `LEG`). Trailing phase/site digits (chars 4–6) are
 * intentionally ignored because legacy account formats vary (`BARSO2`, `PRR003`, `LEG0S2`).
 */
export function matchAccountServiceArea(accountRaw: string): ServiceAreaDef | null {
  const clean = accountRaw.replace(/[^a-z0-9]/gi, '').toUpperCase();
  if (clean.length < 3) return null;
  const prefix = clean.slice(0, 3);
  if (prefix === 'BAR' || prefix === 'PRR' || prefix === 'PR2' || prefix === 'DHP' || prefix === 'LEG') {
    return SERVICE_AREAS[prefix];
  }
  return null;
}

const CUSTOMER_ZONE_ACTIVITIES = new Set([
  'meter_inst',
  'meter_replacement',
  'meter_relocation',
  'meter_test',
  'meter_check_indiv',
  'reconnection',
  'disconnection',
]);

const WELL_ONLY_ACTIVITIES = new Set([
  'well_pull_out',
  'water_level_monitoring',
]);

const FACILITY_POWER_ACTIVITIES = new Set([
  'pump_monitoring',
  'facility_outage',
  'thermal_scanning',
  'genset_monitoring',
  'genset_fuel_refill',
  'genset_fuel_distribution',
]);

const CHLORINE_AND_TRANSFER_ACTIVITIES = new Set([
  'chlorine_refill',
  'stock_transfer',
]);

/**
 * Filters saved PM locations strictly to sites relevant to the chosen activity
 * (and optional 3-char account area prefix). Inactive assets (such as `LEG Well 2`)
 * are hidden unless explicitly allowed or already saved on the edited record.
 */
export function filterLocationsForActivity<T extends SiteCatalogEntry>(
  catalog: readonly T[],
  activityType: string,
  opts?: {
    includeInactive?: boolean;
    areaCodeFilter?: ServiceAreaCode | null;
    legacyAllowed?: readonly string[];
  },
): T[] {
  const legacySet = new Set((opts?.legacyAllowed ?? []).map((x) => norm(x)));

  const activePool = catalog.filter((entry) => {
    if (legacySet.has(norm(entry.name))) return true;
    const meta = resolveSiteMetadata(entry);
    return opts?.includeInactive ? true : meta.isActive;
  });

  const isAllowedByActivity = (entry: T): boolean => {
    if (legacySet.has(norm(entry.name))) return true;
    const meta = resolveSiteMetadata(entry);

    if (opts?.areaCodeFilter && meta.areaCode && meta.areaCode !== opts.areaCodeFilter) {
      return false;
    }

    if (!activityType) {
      return true;
    }

    if (meta.siteType === 'other') {
      return true;
    }

    if (activityType === 'flushing') {
      return meta.siteType === 'zone' || meta.siteType === 'well';
    }

    if (activityType === 'chemical_dosing' || activityType === 'plant_meter_repair') {
      return norm(entry.name) === 'pavia plant';
    }
    if (activityType === 'backwash') {
      return meta.siteType === 'plant';
    }
    if (activityType === 'desludging') {
      return (
        norm(entry.name) === 'pavia plant' ||
        /^pavia plant (floc tank [123]|clarifier [12])$/.test(norm(entry.name))
      );
    }
    if (activityType === 'bag_filter_replacement') {
      if (isWakeboardPlantSite(entry.name) || isWakeboardSubAsset(entry.name)) return false;
      return norm(entry.name) === 'pavia plant' || meta.siteType === 'well';
    }
    if (WELL_ONLY_ACTIVITIES.has(activityType)) {
      return meta.siteType === 'well';
    }
    if (activityType === 'production_meter_reading') {
      if (isWakeboardPlantSite(entry.name)) return false;
      return meta.siteType === 'well' || meta.siteType === 'plant';
    }
    if (activityType === 'tank_cleaning') {
      return (
        meta.siteType === 'plant' ||
        meta.siteType === 'tank' ||
        meta.siteType === 'sedimentation' ||
        meta.tankType !== 'none'
      );
    }
    if (activityType === 'tank_opening') {
      return (
        meta.siteType === 'plant' ||
        meta.siteType === 'tank' ||
        meta.siteType === 'yard' ||
        meta.tankType !== 'none'
      );
    }
    if (CHLORINE_AND_TRANSFER_ACTIVITIES.has(activityType)) {
      if (
        isWakeboardSubAsset(entry.name) ||
        isPaviaPlantSubAsset(entry.name) ||
        meta.inventorySiteName === 'Wakeboard Plant' ||
        meta.inventorySiteName === 'Pavia Plant'
      ) {
        return false;
      }
      return (
        meta.siteType === 'plant' ||
        meta.siteType === 'well' ||
        meta.siteType === 'pumphouse' ||
        meta.siteType === 'tank' ||
        meta.siteType === 'yard'
      );
    }
    if (FACILITY_POWER_ACTIVITIES.has(activityType)) {
      if (isPaviaPlantSubAsset(entry.name) || meta.inventorySiteName === 'Pavia Plant') {
        return false;
      }
      return (
        meta.siteType === 'plant' ||
        meta.siteType === 'well' ||
        meta.siteType === 'pumphouse' ||
        meta.siteType === 'tank' ||
        meta.siteType === 'yard'
      );
    }
    if (activityType === 'meter_check_bulk') {
      if (isPaviaPlantSubAsset(entry.name) || meta.inventorySiteName === 'Pavia Plant') {
        return false;
      }
      return (
        meta.siteType === 'bulk_meter' ||
        meta.siteType === 'plant' ||
        meta.siteType === 'well' ||
        meta.siteType === 'pumphouse' ||
        meta.siteType === 'tank' ||
        meta.siteType === 'zone'
      );
    }
    if (CUSTOMER_ZONE_ACTIVITIES.has(activityType)) {
      return meta.siteType === 'zone';
    }
    return true;
  };

  const filtered = activePool.filter(isAllowedByActivity);
  return filtered;
}

export const SITE_TYPE_OPTIONS: ReadonlyArray<{ value: SiteType; label: string }> = [
  { value: 'well', label: 'Well' },
  { value: 'pumphouse', label: 'Pumphouse (Control Room)' },
  { value: 'zone', label: 'Phase / Village / Site' },
  { value: 'tank', label: 'Water Tank (EWT / Ground)' },
  { value: 'plant', label: 'Treatment Plant' },
  { value: 'sedimentation', label: 'Sedimentation Channel' },
  { value: 'bulk_meter', label: 'Bulk Meter' },
  { value: 'yard', label: 'Storage Yard' },
  { value: 'other', label: 'Other / General Site' },
];

export const SERVICE_AREA_CODE_OPTIONS: ReadonlyArray<{ value: ServiceAreaCode; label: string }> = [
  { value: 'BAR', label: 'BAR (Sta. Barbara)' },
  { value: 'PRR', label: 'PRR (Pavia Resort)' },
  { value: 'PR2', label: 'PR2 (Pavia Resort 2)' },
  { value: 'DHP', label: 'DHP (Deca Homes Pavia)' },
  { value: 'LEG', label: 'LEG (Leganes)' },
];

export const TANK_TYPE_OPTIONS: ReadonlyArray<{ value: TankType; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'ewt', label: 'Elevated Water Tank (EWT)' },
  { value: 'ground', label: 'Ground Tank' },
  { value: 'water_tank', label: 'Water Tank (Storage)' },
  { value: 'sedimentation', label: 'Sedimentation Basin / Channel' },
];

export function defaultSiteTypeForActivity(activityType: string): SiteType {
  if (!activityType) return 'other';
  if (WELL_ONLY_ACTIVITIES.has(activityType) || activityType === 'bag_filter_replacement') return 'well';
  if (activityType === 'flushing' || CUSTOMER_ZONE_ACTIVITIES.has(activityType)) return 'zone';
  if (activityType === 'tank_opening' || activityType === 'tank_cleaning') return 'tank';
  if (activityType === 'backwash' || activityType === 'chemical_dosing' || activityType === 'desludging' || activityType === 'plant_meter_repair') return 'plant';
  if (activityType === 'meter_check_bulk') return 'bulk_meter';
  if (CHLORINE_AND_TRANSFER_ACTIVITIES.has(activityType) || FACILITY_POWER_ACTIVITIES.has(activityType)) return 'well';
  return 'other';
}

export const STATION_QUICK_ACTIVITIES: Record<string, readonly string[]> = {
  PL: [
    'pump_monitoring',
    'backwash',
    'desludging',
    'chemical_dosing',
    'bag_filter_replacement',
    'chlorine_refill',
    'water_sampling',
    'stock_transfer',
  ],
  FD: [
    'pressure_monitoring', 'flushing',
    'leak_repair',
    'meter_inst',
    'meter_replacement',
    'reconnection',
    'disconnection',
    'meter_test',
  ],
  WD: [
    'pump_monitoring',
    'backwash',
    'chlorine_refill',
    'water_sampling',
    'water_level_monitoring',
    'genset_monitoring',
    'stock_transfer',
  ],
  DEFAULT: [
    'pump_monitoring',
    'flushing',
    'leak_repair',
    'water_sampling',
    'backwash',
    'chlorine_refill',
    'meter_inst',
  ],
};

/**
 * Returns 1-tap quick sub-unit names (`BAR Phase 1–4`, `PRR Village 1–4`, `LEG Site 1–5`,
 * `DHP Phase 1–2`) for a matched customer account area code.
 */
export function getSubUnitQuickSitesForArea(
  areaCode: RealServiceAreaCode,
  catalog: readonly SiteCatalogEntry[],
): string[] {
  const area = SERVICE_AREAS[areaCode];
  const savedByKey = new Map(catalog.map((c) => [norm(c.name), c.name]));
  return area.subUnits.map((canonical) => savedByKey.get(norm(canonical)) ?? canonical);
}

/** Human-readable scope label explaining why saved sites are filtered for an activity. */
export function getActivityLocationScopeLabel(activityType: string): string | null {
  if (!activityType) return null;
  if (WELL_ONLY_ACTIVITIES.has(activityType)) return 'Wells only';
  if (activityType === 'flushing') return 'Phases, Villages, Sites & Wells';
  if (activityType === 'tank_cleaning') return 'Tanks & Sedimentation';
  if (activityType === 'tank_opening') return 'Tanks & Tank Sites';
  if (activityType === 'backwash') return 'Treatment Plants';
  if (activityType === 'desludging') return 'Pavia Plant · Floc Tanks 1–3 & Clarifiers 1–2';
  if (activityType === 'chemical_dosing' || activityType === 'plant_meter_repair') return 'Pavia Plant only';
  if (activityType === 'bag_filter_replacement') return 'Pavia Plant & Wells';
  if (CHLORINE_AND_TRANSFER_ACTIVITIES.has(activityType)) return 'Plants, Pumphouses, Wells, Tanks & Yards';
  if (FACILITY_POWER_ACTIVITIES.has(activityType)) return 'Plants, Pumphouses, Wells, Tanks & Yards';
  if (CUSTOMER_ZONE_ACTIVITIES.has(activityType)) return 'Phases, Villages & Sites';
  if (activityType === 'meter_check_bulk') return 'Bulk Meters & Network';
  return null;
}

/** Concise type pill shown beside each saved location in combobox / picker suggestions. */
export function formatSiteTypeBadge(entry: SiteCatalogEntry & { stationCode?: string }): string {
  const meta = resolveSiteMetadata(entry);
  switch (meta.siteType) {
    case 'plant':
      return 'Plant';
    case 'well':
      if (meta.tankType === 'ewt') return 'Well · EWT';
      if (meta.tankType === 'ground') return 'Well · Ground Tank';
      return 'Well';
    case 'pumphouse':
      return meta.tankType === 'ground' ? 'Pumphouse · Ground Tank' : 'Pumphouse';
    case 'tank': {
      const n = norm(entry.name);
      if (/\bproduct\s*tank\b/.test(n)) return 'Product Tank';
      if (meta.tankType === 'ewt') return 'EWT Tank';
      if (meta.tankType === 'ground') return 'Ground Tank';
      if (meta.tankType === 'water_tank') return 'Water Tank';
      return 'Tank';
    }
    case 'sedimentation': {
      const n = norm(entry.name);
      if (/\bfloc\b/.test(n)) return 'Floc Tank';
      if (/\bclarifier\b/.test(n)) return 'Clarifier';
      if (/\bsettling\b/.test(n)) return 'Settling Tank';
      return 'Sedimentation';
    }
    case 'bulk_meter':
      return 'Bulk Meter';
    case 'zone': {
      const n = norm(entry.name);
      if (/\bvillage\b/.test(n)) return 'Village';
      if (/\bsite\b/.test(n)) return 'Site';
      if (/\bphase\b/.test(n)) return 'Phase';
      return 'Zone';
    }
    case 'yard':
      return meta.tankType === 'ground' ? 'Yard · Ground Tank' : 'Yard';
    default:
      return entry.stationCode ? `${entry.stationCode} sub-site` : 'Saved';
  }
}
