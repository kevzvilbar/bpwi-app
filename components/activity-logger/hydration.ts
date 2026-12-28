import { currentMeterType } from '@/lib/meter-registry';
import {
  ACTIVITY_TYPES,
  computeMeterTestResult,
  resolveActivityTypeFromPm,
  type DailyActivityRow,
} from '@/lib/activity-types';
import { extractActivityStoragePath, resolveActivityPhotoUrl } from '@/lib/activity-media';
import { extractGpsMetadata, type GpsSource } from '@/lib/gps-accuracy';
import { getDefaultPmPerformers } from '@/lib/pm-credit';
import {
  currentManilaHHMM,
  hydrateActivityDetailFields,
  INITIAL_ACTIVITY_DETAIL_FIELDS,
  INITIAL_PLANT_METER_REPAIR_STATE,
  type ActivityDetailFieldsState,
} from '@/lib/activity-logger-details';
import { resolvePlantMeterDisplayName } from '@/lib/activities/plant-meter-repair';
import { buildSavedLocationCatalog, resolveSavedLocation } from '@/lib/pm-locations';
import { extractOfflineBlobId } from '@/lib/offline-sync-core';
import { getOfflinePhotoBlob } from '@/lib/offline-queue';
import {
  DESLUDGING_ACTIVITY_TYPE,
  extractDesludgingUnitsFromText,
  INITIAL_DESLUDGING_STATE,
  isDesludgingSite,
} from '@/lib/desludging';
import type { ActivityPhotoEntry } from '@/components/ActivityMediaCapture';
import {
  toManilaHHMM,
  type ActivityLoggerModalProps,
  type LoggerArea,
  type LoggerAssignment,
  type LoggerOperator,
  type LoggerShift,
} from './types';

export type EditFormHydration = {
  activityType: string;
  leadOpId: string;
  crewOpIds: string[];
  shiftTypeId: string;
  areaCodeId: string;
  siteOrWell: string;
  legacyAllowedSites: string[];
  selectedGensetId: string;
  blockLot: string;
  notes: string;
  gpsLat: number | null;
  gpsLng: number | null;
  gpsAccuracyM: number | null;
  gpsSource: GpsSource | null;
  photos: ActivityPhotoEntry[];
  startedHHMM: string;
  completedHHMM: string;
  details: ActivityDetailFieldsState;
};

export function computeEditFormHydration(ea: DailyActivityRow): EditFormHydration {
  const d = (ea.details ?? {}) as Record<string, unknown>;
  const gpsMeta = extractGpsMetadata(d);
  const hydrated = hydrateActivityDetailFields(d);

  let initialEditSite = ea.site_or_well ?? '';
  if (!initialEditSite) {
    const legacySite =
      ea.activity_type === 'tank_cleaning'
        ? hydrated.tankCleaning.tankId
        : ea.activity_type === 'backwash'
          ? hydrated.filterUnit
          : ea.activity_type === 'thermal_scanning'
            ? hydrated.scannedEquipment
            : ea.activity_type === 'water_sampling'
              ? hydrated.samplePoint
              : '';
    if (legacySite) {
      initialEditSite = legacySite;
    }
  }

  if (ea.activity_type === 'well_pull_out') {
    hydrated.wellPullout = {
      ...hydrated.wellPullout,
      dateStarted: hydrated.wellPullout.dateStarted || ea.activity_date,
      timeStarted: hydrated.wellPullout.timeStarted || toManilaHHMM(ea.started_at),
      timeFinished: hydrated.wellPullout.timeFinished || toManilaHHMM(ea.completed_at),
      overallRemarks: hydrated.wellPullout.overallRemarks || (ea.notes ?? ''),
    };
  } else if (ea.activity_type === 'tank_cleaning') {
    hydrated.tankCleaning = {
      ...hydrated.tankCleaning,
      dateStarted: hydrated.tankCleaning.dateStarted || ea.activity_date,
      timeStarted: hydrated.tankCleaning.timeStarted || toManilaHHMM(ea.started_at),
      timeFinished: hydrated.tankCleaning.timeFinished || toManilaHHMM(ea.completed_at),
      conclusionRecommendations: hydrated.tankCleaning.conclusionRecommendations || (ea.notes ?? ''),
    };
  } else if ((ea.activity_type === 'reconnection' || ea.activity_type === 'disconnection') && !hydrated.currentMeterReading) {
    hydrated.currentMeterReading = hydrated.newMeterReading || hydrated.oldMeterReading;
  }

  return {
    activityType: ea.activity_type,
    leadOpId: ea.lead_operator_id ?? '',
    crewOpIds: ea.crew_operator_ids ?? [],
    shiftTypeId: ea.shift_type_id ?? '',
    areaCodeId: ea.area_code_id ?? '',
    siteOrWell: initialEditSite,
    legacyAllowedSites: initialEditSite ? [initialEditSite] : [],
    selectedGensetId: ea.genset_id ?? '',
    blockLot: ea.block_lot ?? '',
    notes: ea.notes ?? '',
    gpsLat: ea.gps_lat,
    gpsLng: ea.gps_lng,
    gpsAccuracyM: gpsMeta.gpsAccuracyM,
    gpsSource: gpsMeta.gpsSource ?? (ea.gps_lat != null && ea.gps_lng != null ? 'gps' : null),
    photos: (ea.photo_urls ?? []).map((u, idx) => {
      const sp = ea.photo_storage_paths?.[idx] ?? extractActivityStoragePath(u);
      const resolved = resolveActivityPhotoUrl(u, sp);
      return { url: resolved, storagePath: sp, preview: resolved };
    }),
    startedHHMM: toManilaHHMM(ea.started_at),
    completedHHMM: toManilaHHMM(ea.completed_at) || currentManilaHHMM(),
    // A shutdown log keeps its own time field, which is never pre-filled with the current time.
    details: ea.activity_type === 'facility_outage'
      ? { ...hydrated, outageDate: ea.activity_date, outageTime: toManilaHHMM(ea.completed_at) }
      : ea.details?.workOngoing === true ? { ...hydrated, ongoingRepairType: ea.activity_type } : hydrated,
  };
}

export type NewFormDefaults = {
  activityType: string;
  leadOpId: string;
  crewOpIds: string[];
  shiftTypeId: string;
  areaCodeId: string;
  areaTouched: boolean;
  siteOrWell: string;
  legacyAllowedSites: string[];
  blockLot: string;
  details: ActivityDetailFieldsState;
};

export function computeNewFormDefaults(
  props: ActivityLoggerModalProps,
  asgMap: Map<string, LoggerAssignment>,
  stAreas: LoggerArea[],
  stIdSet: Set<string>,
  paviaPlantSiteName: string,
): NewFormDefaults {
  const baseDetails: ActivityDetailFieldsState = {
    ...INITIAL_ACTIVITY_DETAIL_FIELDS,
    ...(props.linkedPmTask && resolveActivityTypeFromPm(props.linkedPmTask, props.pmActivityTypes) === 'genset_monitoring'
      ? { gensetCause: 'PMS' as const }
      : {}),
    ...(props.initialPlantMeterKey
      ? {
          plantMeterRepair: {
            ...INITIAL_PLANT_METER_REPAIR_STATE,
            meterKey: props.initialPlantMeterKey,
            meterLabel: resolvePlantMeterDisplayName(props.initialPlantMeterKey),
          },
        }
      : {}),
    accountNumber: props.linkedJobOrder?.account_number ?? '',
    accountName: props.linkedJobOrder?.account_name ?? '',
  };

  const pmMapped = props.linkedPmTask ? resolveActivityTypeFromPm(props.linkedPmTask, props.pmActivityTypes) : undefined;
  const initAct = props.linkedJobOrder?.activity_type || pmMapped || props.initialActivityType || 'pump_monitoring';
  const resolvedInitAct = ACTIVITY_TYPES.some((a) => a.id === initAct) ? initAct : 'pump_monitoring';

  const pmDefaults = props.linkedPmTask ? getDefaultPmPerformers(props.linkedPmTask, props.operatorId) : [];
  const defaultLead =
    props.initialLeadOperatorId ??
    props.linkedJobOrder?.assigned_operator_ids?.[0] ??
    pmDefaults[0] ??
    (props.linkedPmTask ? '' : (props.operatorId ?? ''));
  const linkedCrew = props.linkedJobOrder?.assigned_operator_ids ?? pmDefaults;
  const crewOpIds = linkedCrew.filter((id) => id && id !== defaultLead);

  const asg = defaultLead ? asgMap.get(defaultLead) : undefined;
  const shiftTypeId = asg?.shift_type_id ?? '';
  const pmLocText = (props.linkedPmTask?.locations ?? []).join(' ').toLowerCase();
  const pmMatchedArea = pmLocText
    ? stAreas.find((a) => pmLocText.includes(a.code.toLowerCase()) || (a.name && pmLocText.includes(a.name.toLowerCase())))
    : undefined;

  let areaCodeId = stAreas[0]?.id ?? '';
  let areaTouched = false;
  if (props.linkedJobOrder?.area_code_id) {
    areaCodeId = props.linkedJobOrder.area_code_id;
    areaTouched = true;
  } else if (pmMatchedArea) {
    areaCodeId = pmMatchedArea.id;
    areaTouched = true;
  } else if (asg?.area_code_id && stIdSet.has(asg.area_code_id)) {
    areaCodeId = asg.area_code_id;
  }

  let initialSite = '';
  let legacyAllowed: string[] = [];
  let details = baseDetails;

  if (props.linkedJobOrder?.site_or_well) {
    initialSite = props.linkedJobOrder.site_or_well;
    legacyAllowed = [initialSite];
  } else if (props.linkedPmTask) {
    const initCatalog = buildSavedLocationCatalog(props.pmLocations ?? [], props.areas);
    const pmLocs = (props.linkedPmTask.locations ?? []).map((x) => x.trim()).filter(Boolean);
    if (resolvedInitAct === DESLUDGING_ACTIVITY_TYPE) {
      const singleLoc = pmLocs.length === 1 ? resolveSavedLocation(initCatalog, pmLocs[0]) : undefined;
      initialSite = singleLoc && isDesludgingSite(singleLoc.name) ? singleLoc.name : paviaPlantSiteName;
      const pmUnits = extractDesludgingUnitsFromText(
        props.linkedPmTask.title,
        props.linkedPmTask.asset,
        ...pmLocs,
      );
      if (pmUnits.length > 0) {
        details = {
          ...INITIAL_ACTIVITY_DETAIL_FIELDS,
          desludging: { ...INITIAL_DESLUDGING_STATE, units: pmUnits },
        };
      }
    } else if (pmLocs.length === 1) {
      const matched = resolveSavedLocation(initCatalog, pmLocs[0]);
      if (matched) {
        initialSite = matched.name;
      } else {
        initialSite = pmLocs[0];
        legacyAllowed = [pmLocs[0]];
      }
    } else {
      initialSite = ''; // A multi-site task needs one explicit saved site.
    }
  } else if (props.initialSiteOrWell) {
    initialSite = props.initialSiteOrWell;
    if (props.restoring) {
      legacyAllowed = [initialSite];
      details = { ...details, outageEvent: 'restoration', outageCause: '' };
    }
  } else if (resolvedInitAct === DESLUDGING_ACTIVITY_TYPE) {
    initialSite = paviaPlantSiteName;
  }

  return {
    activityType: currentMeterType(resolvedInitAct),
    leadOpId: defaultLead,
    crewOpIds,
    shiftTypeId,
    areaCodeId,
    areaTouched,
    siteOrWell: initialSite || (initAct==='plant_meter_repair' ? paviaPlantSiteName : ''),
    legacyAllowedSites: legacyAllowed,
    blockLot: props.linkedJobOrder?.block_lot ?? '',
    details: currentMeterType(resolvedInitAct) !== 'meter_repair' ? details : {
      ...details, meterClass: initAct === 'meter_check_bulk' ? 'Bulk' : initAct === 'meter_check_indiv' ? 'Individual' :
        initAct==='plant_meter_repair' ? 'Plant' : '',
      workPerformed:initAct.startsWith('meter_check') ? 'Checking' : '',
      meterId:props.initialPlantMeterKey ? 'pavia:'+props.initialPlantMeterKey : '',
      plantMeterRepair:{...details.plantMeterRepair,issueFound:'',meterKey:props.initialPlantMeterKey ?? ''},
    },
  };
}

export async function hydrateDraftPhotoEntries(
  draftPhotos: Array<{ url: string; storagePath: string | null }>,
  trackObjectUrl: (blob: Blob) => string,
): Promise<ActivityPhotoEntry[]> {
  return Promise.all(
    draftPhotos.map(async (ph) => {
      const blobId = extractOfflineBlobId(ph.url);
      if (blobId) {
        const blob = await getOfflinePhotoBlob(blobId);
        if (blob) {
          const previewUrl = trackObjectUrl(blob);
          return { url: ph.url, storagePath: ph.storagePath, preview: previewUrl || ph.url };
        }
      }
      const resolved = ph.url.startsWith('data:image/')
        ? ph.url
        : resolveActivityPhotoUrl(ph.url, ph.storagePath);
      return { url: resolved, storagePath: ph.storagePath, preview: resolved };
    }),
  );
}

export function partitionCrewOperators(
  operators: LoggerOperator[],
  leadOpId: string,
  asgByOp: Map<string, LoggerAssignment>,
  shiftBy: Map<string, LoggerShift>,
  areaCodeId: string,
  shiftTypeId: string,
): { sameShiftOps: LoggerOperator[]; otherOps: LoggerOperator[] } {
  const sameShiftOps: LoggerOperator[] = [];
  const otherOps: LoggerOperator[] = [];
  for (const op of operators) {
    if (op.id === leadOpId) continue;
    const asg = asgByOp.get(op.id);
    const s = asg?.shift_type_id ? shiftBy.get(asg.shift_type_id) : undefined;
    const onDuty = Boolean(s && !s.is_off);
    const sameAreaOrShift =
      onDuty &&
      ((areaCodeId && asg?.area_code_id === areaCodeId) ||
        (shiftTypeId && asg?.shift_type_id === shiftTypeId) ||
        !areaCodeId);
    if (sameAreaOrShift) sameShiftOps.push(op);
    else otherOps.push(op);
  }
  return { sameShiftOps, otherOps };
}

export function computeMeterCalcFromDetails(details: ActivityDetailFieldsState) {
  const toNum = (v: string) => (v.trim() === '' ? null : Number(v));
  const refV = Number(details.refVolumeM3) || 0.01;
  return computeMeterTestResult(
    toNum(details.initialReading),
    toNum(details.reading1),
    toNum(details.reading2),
    toNum(details.reading3),
    refV,
  );
}
