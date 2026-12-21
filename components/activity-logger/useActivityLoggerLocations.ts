'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FUEL_ACTIVITY_TYPES, hydrateFuelActivitiesDetails } from '@/lib/fuel-activities';
import { parse12DigitAccount } from '@/lib/activity-types';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { PLANT_METER_REPAIR_ACTIVITY_TYPE } from '@/lib/activities/plant-meter-repair';
import { PUMP_VFD_FIELD_KEYS, resolvePumpVfdConfig } from '@/lib/pump-vfd';
import {
  buildSavedLocationCatalog,
  normalizeLocationKey,
  type PmLocationRow,
} from '@/lib/pm-locations';
import {
  filterLocationsForActivity,
  getSubUnitQuickSitesForArea,
  matchAccountServiceArea,
} from '@/lib/site-topology';
import {
  findActiveGensetsAtFacilityRoot,
  GENSET_EVENT_ACTIVITY_TYPES,
  type GensetRow,
} from '@/lib/gensets';
import {
  CHLORINE_REFILL_ACTIVITY_TYPE,
  clearDualChlorinationPointState,
  isDualChlorinationPlantSite,
} from '@/lib/chlorine-refill';
import {
  CHEMICAL_DOSING_ACTIVITY_TYPE,
  isPaviaPlantSite,
  resolvePaviaPlantSiteName,
} from '@/lib/chemical-dosing';
import {
  BAG_FILTER_ACTIVITY_TYPE,
  defaultMicronForSite,
  INITIAL_BAG_FILTER_STATE,
} from '@/lib/bag-filter';
import {
  DESLUDGING_ACTIVITY_TYPE,
  isDesludgingSite,
  normalizeDesludgingUnit,
} from '@/lib/desludging';
import type { ActivityLoggerModalProps, LoggerArea } from './types';

type Params = {
  p: ActivityLoggerModalProps;
  stationAreas: LoggerArea[];
  activityType: string;
  setActivityType: (next: string) => void;
  areaCodeId: string;
  setAreaCodeId: (next: string) => void;
  areaTouched: boolean;
  siteOrWell: string;
  setSiteOrWell: React.Dispatch<React.SetStateAction<string>>;
  selectedGensetId: string;
  legacyAllowedSites: string[];
  setBlockLot: React.Dispatch<React.SetStateAction<string>>;
  details: ActivityDetailFieldsState;
  setDetails: React.Dispatch<React.SetStateAction<ActivityDetailFieldsState>>;
};

export function useActivityLoggerLocations({
  p,
  stationAreas,
  activityType,
  setActivityType,
  areaCodeId,
  setAreaCodeId,
  areaTouched,
  siteOrWell,
  setSiteOrWell,
  selectedGensetId,
  legacyAllowedSites,
  setBlockLot,
  details,
  setDetails,
}: Params) {
  const [localPmLocations, setLocalPmLocations] = useState<PmLocationRow[]>(() => p.pmLocations ?? []);
  // A purchase quantity is never a refill quantity. Keep each transaction's
  // draft isolated for the lifetime of this form, including vehicle fuel.
  const fuelDrafts = useRef(new Map<string, ActivityDetailFieldsState['fuel']>());
  useEffect(() => { fuelDrafts.current.clear(); }, [p.open, p.editingActivity?.id, p.date, siteOrWell]);
  const lastParsedRef = useRef('');

  const { onPmLocationAdded } = p;
  useEffect(() => {
    setLocalPmLocations(p.pmLocations ?? []);
  }, [p.pmLocations]);

  const handlePmLocationAdded = useCallback(
    (row: PmLocationRow) => {
      setLocalPmLocations((prev) => {
        const key = normalizeLocationKey(row.name);
        if (prev.some((x) => x.id === row.id || normalizeLocationKey(x.name) === key)) return prev;
        return [...prev, row];
      });
      onPmLocationAdded?.(row);
    },
    [onPmLocationAdded],
  );

  const locationCatalog = useMemo(
    () => buildSavedLocationCatalog(localPmLocations, p.areas),
    [localPmLocations, p.areas],
  );
  const detectedAccountArea = useMemo(
    () => matchAccountServiceArea(details.accountNumber),
    [details.accountNumber],
  );
  const activityLocationCatalog = useMemo(
    () =>
      activityType === 'pressure_monitoring' ? locationCatalog.filter(p => p.pressure_min_psi != null && p.is_active !== false) :
      filterLocationsForActivity(locationCatalog, activityType, {
        areaCodeFilter: detectedAccountArea?.code ?? null,
        legacyAllowed: legacyAllowedSites,
      }),
    [locationCatalog, activityType, detectedAccountArea, legacyAllowedSites],
  );
  const accountQuickSites = useMemo(
    () =>
      detectedAccountArea
        ? getSubUnitQuickSitesForArea(detectedAccountArea.code, activityLocationCatalog)
        : undefined,
    [detectedAccountArea, activityLocationCatalog],
  );
  const maxPmLocationSortOrder = useMemo(
    () => (localPmLocations.length > 0 ? Math.max(...localPmLocations.map((l) => l.sort_order)) : -1),
    [localPmLocations],
  );
  const canManagePmLocations = Boolean(p.canManagePmLocations ?? (p.role === 'admin' || p.role === 'scheduler'));

  const isPaviaOnlyActivity = activityType === CHEMICAL_DOSING_ACTIVITY_TYPE || activityType === PLANT_METER_REPAIR_ACTIVITY_TYPE;
  const paviaPlantSiteName = useMemo(
    () => resolvePaviaPlantSiteName(locationCatalog.map((l) => l.name)),
    [locationCatalog],
  );

  const handleSiteOrWellChange = useCallback(
    (nextSite: string) => {
      setSiteOrWell(nextSite);
      if (nextSite!==siteOrWell) setDetails(prev=>({...prev,meterId:'',registerValue:'',meterResetNote:'',readingKind:'daily'}));
      if (activityType === DESLUDGING_ACTIVITY_TYPE) {
        const unitFromSite = normalizeDesludgingUnit(nextSite);
        if (unitFromSite) {
          setDetails((prev) =>
            prev.desludging.units.length === 0
              ? { ...prev, desludging: { ...prev.desludging, units: [unitFromSite] } }
              : prev,
          );
        }
      }
      if (activityType === CHLORINE_REFILL_ACTIVITY_TYPE && !isDualChlorinationPlantSite(nextSite)) {
        setDetails((prev) => {
          const cleared = clearDualChlorinationPointState(prev.chlorine);
          return cleared === prev.chlorine ? prev : { ...prev, chlorine: cleared };
        });
      }
      if (activityType === 'pump_monitoring' && nextSite !== siteOrWell) {
        setDetails(prev => ({ ...prev, totalizerReading: '', meterMultiplier: '', meterResetNote: '', wellSourceId: '' }));
        const allowed = new Set(resolvePumpVfdConfig(nextSite).fields.map((f) => f.key));
        setDetails((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const key of PUMP_VFD_FIELD_KEYS) {
            if (!allowed.has(key) && prev[key] !== '') {
              next[key] = '';
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }
    },
    [activityType, siteOrWell, setSiteOrWell, setDetails],
  );

  const handleActivityTypeChange = useCallback(
    (nextType: string) => {
      if (nextType !== activityType) {
        if (FUEL_ACTIVITY_TYPES.has(activityType)) fuelDrafts.current.set(activityType, details.fuel);
        if (FUEL_ACTIVITY_TYPES.has(nextType)) {
          const fuel = fuelDrafts.current.get(nextType) ?? hydrateFuelActivitiesDetails({});
          setDetails(prev => ({ ...prev, fuel }));
        }
      }
      setActivityType(nextType);
      if (nextType!==activityType) setDetails(prev=>({...prev,meterId:'',meterClass:'',workPerformed:'',repairResult:'',
        plantMeterRepair:{...prev.plantMeterRepair,issueFound:'',meterKey:'',meterLabel:''},
        registerValue:'',totalizerReading:'',wellSourceId:'',meterMultiplier:'',meterResetNote:'',readingKind:'daily',meterCondition:'Normal'}));
      if (nextType !== activityType && [nextType, activityType].includes('pressure_monitoring')) {
        setDetails(prev => ({ ...prev, pressurePsi: '' }));
        setSiteOrWell('');
        if (nextType === 'pressure_monitoring') return;
      }
      if (!p.editingActivity && nextType === DESLUDGING_ACTIVITY_TYPE) {
        setSiteOrWell((prev) => (isDesludgingSite(prev) ? prev : paviaPlantSiteName));
        return;
      }
      if (!p.editingActivity && nextType !== CHEMICAL_DOSING_ACTIVITY_TYPE && nextType !== PLANT_METER_REPAIR_ACTIVITY_TYPE) {
        const nextCatalog = filterLocationsForActivity(locationCatalog, nextType, {
          areaCodeFilter: detectedAccountArea?.code ?? null,
          legacyAllowed: legacyAllowedSites,
        });
        const allowedKeys = new Set(nextCatalog.map((c) => normalizeLocationKey(c.name)));
        setSiteOrWell((prev) => {
          const trimmed = prev.trim();
          if (!trimmed) return prev;
          return allowedKeys.has(normalizeLocationKey(trimmed)) ? prev : '';
        });
      }
    },
    [activityType, details.fuel, setDetails, p.editingActivity, locationCatalog, detectedAccountArea, legacyAllowedSites, paviaPlantSiteName, setActivityType, setSiteOrWell],
  );

  useEffect(() => {
    if (!p.open) return;
    if (isPaviaOnlyActivity) {
      if (!isPaviaPlantSite(siteOrWell)) setSiteOrWell(paviaPlantSiteName);
      if (!areaTouched) {
        const plArea = stationAreas.find((a) => a.code.trim().toUpperCase() === 'PL');
        if (plArea && areaCodeId !== plArea.id) setAreaCodeId(plArea.id);
      }
      return;
    }
    if (activityType === DESLUDGING_ACTIVITY_TYPE && !p.editingActivity && !areaTouched) {
      const plArea = stationAreas.find((a) => a.code.trim().toUpperCase() === 'PL');
      if (plArea && areaCodeId !== plArea.id) setAreaCodeId(plArea.id);
    }
  }, [p.open, p.editingActivity, isPaviaOnlyActivity, activityType, siteOrWell, paviaPlantSiteName, areaTouched, stationAreas, areaCodeId, setSiteOrWell, setAreaCodeId]);

  useEffect(() => {
    if (!p.open || activityType !== BAG_FILTER_ACTIVITY_TYPE || p.editingActivity) return;
    const expectedMicron = defaultMicronForSite(siteOrWell);
    setDetails((prev) => {
      const cur = { ...INITIAL_BAG_FILTER_STATE, ...(prev.bagFilter ?? {}) };
      if (
        cur.newCount !== '' || cur.washedCount !== '' || cur.discardedCount !== '' ||
        (cur.housings?.length ?? 0) > 0 || cur.micronRating === expectedMicron
      ) {
        return prev;
      }
      return { ...prev, bagFilter: { ...cur, micronRating: expectedMicron } };
    });
  }, [p.open, activityType, siteOrWell, p.editingActivity, setDetails]);

  useEffect(() => {
    const parsed = parse12DigitAccount(details.accountNumber);
    if (!parsed) return;
    const clean = details.accountNumber.replace(/[\s-]+/g, '').trim();
    if (clean === lastParsedRef.current) return;
    lastParsedRef.current = clean;
    setBlockLot((prev) => (prev ? prev : parsed.blockLotFormatted));
    if (!areaTouched) {
      const matchedArea = stationAreas.find(
        (a) =>
          a.code.toUpperCase() === parsed.projectCode.toUpperCase() ||
          (a.name ?? '').toUpperCase().includes(parsed.projectCode.toUpperCase()),
      );
      if (matchedArea) setAreaCodeId(matchedArea.id);
    }
  }, [details.accountNumber, areaTouched, stationAreas, setBlockLot, setAreaCodeId]);

  const isGensetEvent = GENSET_EVENT_ACTIVITY_TYPES.has(activityType);
  const gensetSiteMatches = useMemo(
    () =>
      isGensetEvent && p.gensets && p.gensets.length > 0 && siteOrWell.trim()
        ? findActiveGensetsAtFacilityRoot(p.gensets, siteOrWell, locationCatalog)
        : [],
    [isGensetEvent, p.gensets, siteOrWell, locationCatalog],
  );
  const gensetChoices = useMemo(() => {
    if (!isGensetEvent || !p.gensets || p.gensets.length === 0) return [] as GensetRow[];
    return gensetSiteMatches.length > 0 ? gensetSiteMatches : p.gensets.filter((g) => g.status !== 'retired');
  }, [isGensetEvent, p.gensets, gensetSiteMatches]);
  const effectiveGensetId =
    selectedGensetId || (gensetSiteMatches.length === 1 ? gensetSiteMatches[0].id : '');

  return {
    locationCatalog,
    activityLocationCatalog,
    accountQuickSites,
    maxPmLocationSortOrder,
    canManagePmLocations,
    handlePmLocationAdded,
    isPaviaOnlyActivity,
    paviaPlantSiteName,
    handleSiteOrWellChange,
    handleActivityTypeChange,
    isGensetEvent,
    gensetSiteMatches,
    gensetChoices,
    effectiveGensetId,
    resetParsedAccount: () => { lastParsedRef.current = ''; },
  };
}
