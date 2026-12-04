/**
 * Canonical BPWI Service Areas, Plants, Wells, Tanks, Sedimentation Basins,
 * Subdivision Zones, 3-character customer account prefix matching, and
 * activity-aligned location filtering.
 *
 * Intentionally uses zero `@/` imports so Node's native test runner executes it directly.
 */

export type ServiceAreaCode = 'PLANT' | 'BAR' | 'PRR' | 'PR2' | 'DHP' | 'LEG';
export type NetworkGroup = 'bar_pr2_prr_dhp' | 'leganes';
export type SiteType = 'plant' | 'well' | 'tank' | 'sedimentation' | 'bulk_meter' | 'zone' | 'yard' | 'other';
export type TankType = 'ewt' | 'ground' | 'sedimentation' | 'none';

export interface SiteMetadata {
  areaCode: ServiceAreaCode | null;
  siteType: SiteType;
  tankType: TankType;
  networkGroup: NetworkGroup | null;
  inventorySiteName: string | null;
  isActive: boolean;
}

export interface SiteCatalogEntry {
  name: string;
  area_code?: string | null;
  site_type?: string | null;
  tank_type?: string | null;
  network_group?: string | null;
  inventory_site_name?: string | null;
  is_active?: boolean | null;
}

export interface ServiceAreaDef {
  code: Exclude<ServiceAreaCode, 'PLANT'>;
  name: string;
  subUnitLabel: 'Phase' | 'Village' | 'Site';
  subUnits: readonly string[];
  networkGroup: NetworkGroup;
}

export const SERVICE_AREAS: Record<Exclude<ServiceAreaCode, 'PLANT'>, ServiceAreaDef> = {
  BAR: {
    code: 'BAR',
    name: 'Deca Homes Sta. Barbara Resort and Residences',
    subUnitLabel: 'Phase',
    subUnits: ['BAR Phase 1', 'BAR Phase 2', 'BAR Phase 3', 'BAR Phase 4'],
    networkGroup: 'bar_pr2_prr_dhp',
  },
  PRR: {
    code: 'PRR',
    name: 'Deca Homes Pavia Resort and Residences',
    subUnitLabel: 'Village',
    subUnits: ['PRR Village 1', 'PRR Village 2', 'PRR Village 3', 'PRR Village 4'],
    networkGroup: 'bar_pr2_prr_dhp',
  },
  PR2: {
    code: 'PR2',
    name: 'Deca Homes Pavia Resort and Residences 2',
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

const VALID_AREA_CODES = new Set<string>(['PLANT', 'BAR', 'PRR', 'PR2', 'DHP', 'LEG']);
const VALID_SITE_TYPES = new Set<string>(['plant', 'well', 'tank', 'sedimentation', 'bulk_meter', 'zone', 'yard', 'other']);
const VALID_TANK_TYPES = new Set<string>(['ewt', 'ground', 'sedimentation', 'none']);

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

function inferAreaCode(name: string): ServiceAreaCode | null {
  const n = norm(name);
  if (!n) return null;
  if (n.includes('pavia plant') || n.startsWith('wakeboard')) return 'PLANT';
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
 */
export function resolveSiteMetadata(entry: SiteCatalogEntry): SiteMetadata {
  const name = entry.name;
  const n = norm(name);

  const explicitArea = entry.area_code && VALID_AREA_CODES.has(entry.area_code.toUpperCase())
    ? (entry.area_code.toUpperCase() as ServiceAreaCode)
    : null;
  const areaCode = explicitArea ?? inferAreaCode(name);

  const explicitSiteType = entry.site_type && VALID_SITE_TYPES.has(entry.site_type) && entry.site_type !== 'other'
    ? (entry.site_type as SiteType)
    : null;

  let inferredType: SiteType = 'other';
  let inferredTankType: TankType = 'none';
  let inferredInventorySite: string | null = null;

  if (n === 'pavia plant' || n === 'wakeboard plant') {
    inferredType = 'plant';
  } else if (n === 'wakeboard channel') {
    inferredType = 'sedimentation';
    inferredTankType = 'sedimentation';
    inferredInventorySite = 'Wakeboard Plant';
  } else if (n === 'wakeboard well 1' || n === 'wakeboard well 2') {
    inferredType = 'well';
    inferredInventorySite = 'Wakeboard Plant';
  } else if (n === 'dhp court') {
    inferredType = 'yard';
    inferredTankType = 'ground';
  } else if (/\bbulk\b/.test(n)) {
    inferredType = 'bulk_meter';
  } else if (/\bwell\b/.test(n)) {
    inferredType = 'well';
    if (areaCode === 'PRR') inferredTankType = 'ground';
    else if (areaCode === 'BAR' || areaCode === 'PR2') inferredTankType = 'ewt';
  } else if (/\btank\b/.test(n)) {
    inferredType = 'tank';
    if (areaCode === 'DHP') inferredTankType = 'ground';
    else if (areaCode === 'LEG') inferredTankType = 'ewt';
  } else if (/\b(?:phase|village|site)\b/.test(n)) {
    inferredType = 'zone';
  }

  const siteType = explicitSiteType ?? inferredType;
  const explicitTankType = entry.tank_type && VALID_TANK_TYPES.has(entry.tank_type) && entry.tank_type !== 'none'
    ? (entry.tank_type as TankType)
    : null;
  const tankType = explicitTankType ?? inferredTankType;

  const networkGroup: NetworkGroup | null =
    entry.network_group === 'leganes' || entry.network_group === 'bar_pr2_prr_dhp'
      ? entry.network_group
      : areaCode === 'LEG'
        ? 'leganes'
        : areaCode
          ? 'bar_pr2_prr_dhp'
          : null;

  const inventorySiteName = entry.inventory_site_name?.trim() || inferredInventorySite;
  const isActive = entry.is_active !== undefined && entry.is_active !== null
    ? Boolean(entry.is_active)
    : n !== 'leg well 2';

  return {
    areaCode,
    siteType,
    tankType,
    networkGroup,
    inventorySiteName,
    isActive,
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

    if (activityType === 'chemical_dosing') {
      return norm(entry.name) === 'pavia plant';
    }
    if (activityType === 'backwash') {
      return meta.siteType === 'plant';
    }
    if (activityType === 'bag_filter_replacement') {
      if (isWakeboardPlantSite(entry.name) || isWakeboardSubAsset(entry.name)) return false;
      return norm(entry.name) === 'pavia plant' || meta.siteType === 'well';
    }
    if (WELL_ONLY_ACTIVITIES.has(activityType)) {
      return meta.siteType === 'well';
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
      if (isWakeboardSubAsset(entry.name) || meta.inventorySiteName === 'Wakeboard Plant') {
        return false;
      }
      return meta.siteType === 'plant' || meta.siteType === 'well' || meta.siteType === 'tank' || meta.siteType === 'yard';
    }
    if (FACILITY_POWER_ACTIVITIES.has(activityType)) {
      return meta.siteType === 'plant' || meta.siteType === 'well' || meta.siteType === 'tank' || meta.siteType === 'yard';
    }
    if (activityType === 'meter_check_bulk') {
      return (
        meta.siteType === 'bulk_meter' ||
        meta.siteType === 'plant' ||
        meta.siteType === 'well' ||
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
  { value: 'zone', label: 'Phase / Village / Site' },
  { value: 'tank', label: 'Water Tank (EWT / Ground)' },
  { value: 'plant', label: 'Treatment Plant' },
  { value: 'sedimentation', label: 'Sedimentation Channel' },
  { value: 'bulk_meter', label: 'Bulk Meter' },
  { value: 'yard', label: 'Storage Yard' },
  { value: 'other', label: 'Other / General Site' },
];

export const SERVICE_AREA_CODE_OPTIONS: ReadonlyArray<{ value: ServiceAreaCode; label: string }> = [
  { value: 'PLANT', label: 'PLANT (Pavia / Wakeboard)' },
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
  { value: 'sedimentation', label: 'Sedimentation Basin / Channel' },
];

export function defaultSiteTypeForActivity(activityType: string): SiteType {
  if (!activityType) return 'other';
  if (WELL_ONLY_ACTIVITIES.has(activityType) || activityType === 'bag_filter_replacement') return 'well';
  if (activityType === 'flushing' || CUSTOMER_ZONE_ACTIVITIES.has(activityType)) return 'zone';
  if (activityType === 'tank_cleaning' || activityType === 'tank_opening') return 'tank';
  if (activityType === 'backwash' || activityType === 'chemical_dosing') return 'plant';
  if (activityType === 'meter_check_bulk') return 'bulk_meter';
  if (CHLORINE_AND_TRANSFER_ACTIVITIES.has(activityType) || FACILITY_POWER_ACTIVITIES.has(activityType)) return 'well';
  return 'other';
}

export const STATION_QUICK_ACTIVITIES: Record<string, readonly string[]> = {
  PL: [
    'pump_monitoring',
    'backwash',
    'chemical_dosing',
    'bag_filter_replacement',
    'chlorine_refill',
    'water_sampling',
    'stock_transfer',
  ],
  FD: [
    'flushing',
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
  areaCode: Exclude<ServiceAreaCode, 'PLANT'>,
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
  if (activityType === 'chemical_dosing') return 'Pavia Plant only';
  if (activityType === 'bag_filter_replacement') return 'Pavia Plant & Wells';
  if (CHLORINE_AND_TRANSFER_ACTIVITIES.has(activityType)) return 'Plants, Wells, Tanks & Yards';
  if (FACILITY_POWER_ACTIVITIES.has(activityType)) return 'Plants, Wells, Tanks & Yards';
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
    case 'tank':
      if (meta.tankType === 'ewt') return 'EWT Tank';
      if (meta.tankType === 'ground') return 'Ground Tank';
      return 'Tank';
    case 'sedimentation':
      return 'Sedimentation';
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
