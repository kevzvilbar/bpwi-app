import type { MutableRefObject } from 'react';
import { persistActivitySubmission, uploadPendingActivityPhotos } from '@/lib/browser/activity-logger';
import type { computeMeterTestResult, DailyActivityRow } from '@/lib/activity-types';
import { validateJobOrderCompletedAt } from '@/lib/job-order-sla';
import { getErrorMessage, isNetworkErrorMessage } from '@/lib/error-utils';
import { validateRequiredGps, type GpsSource } from '@/lib/gps-accuracy';
import { buildPmActualPerformerIds } from '@/lib/pm-credit';
import {
  buildActivitySubmitPayload,
  type ActivitySubmitPayload,
} from '@/lib/activity-logger-submit';
import { toManilaTimestampIso, type ActivityDetailFieldsState } from '@/lib/activity-logger-details';
import { manilaToday as manilaTodayKey } from '@/lib/date';
import { validateActivityDetails } from '@/lib/activities/registry';
import {
  resolveSavedLocation,
  validateSingleSavedLocation,
  type PmLocationOption,
} from '@/lib/pm-locations';
import {
  findActiveGensetsAtFacilityRoot,
  GENSET_EVENT_ACTIVITY_TYPES,
} from '@/lib/gensets';
import { newClientId, OFFLINE_BLOB_PREFIX } from '@/lib/offline-sync-core';
import { deleteActivityDraft, deleteOfflinePhotoBlobs } from '@/lib/offline-queue';
import { eventTimeError, lateEntryError } from '@/lib/late-entry';
import { FACILITY_OUTAGE_ACTIVITY_TYPE } from '@/lib/facility-outage';
import { isPaviaPlantSite } from '@/lib/chemical-dosing';
import { DESLUDGING_ACTIVITY_TYPE } from '@/lib/desludging';
import type { ActivityPhotoEntry } from '@/components/ActivityMediaCapture';
import type { ActivityLoggerModalProps } from './types';

export type SubmitActivityLoggerParams = {
  props: ActivityLoggerModalProps;
  activityType: string;
  isPaviaOnlyActivity: boolean;
  paviaPlantSiteName: string;
  siteOrWell: string;
  locationCatalog: PmLocationOption[];
  legacyAllowedSites: string[];
  canManagePmLocations: boolean;
  selectedGensetId: string;
  leadOpId: string;
  crewOpIds: string[];
  leadOpName: string;
  performedBySummary: string;
  shiftTypeId: string;
  areaCodeId: string;
  blockLot: string;
  startedHHMM: string;
  completedHHMM: string;
  notes: string;
  details: ActivityDetailFieldsState;
  meterCalc: ReturnType<typeof computeMeterTestResult>;
  gpsLat: number | null;
  gpsLng: number | null;
  gpsAccuracyM: number | null;
  gpsSource: GpsSource | null;
  photos: ActivityPhotoEntry[];
  hasSignature: boolean;
  sigCanvasRef: MutableRefObject<HTMLCanvasElement | null>;
  preparedSig: string | null;
  preparedSigTouched: boolean;
  isSample: boolean;
  joTatJustification: string;
  keepJobOrderOpen: boolean;
  draftKey: string;
  newLogIdRef: MutableRefObject<string>;
  clearDraftTimer: () => void;
  revokeAllObjectUrls: () => void;
  setPhotos: (next: ActivityPhotoEntry[]) => void;
  setDraftRestoredAt: (next: string | null) => void;
  setSubmitting: (next: boolean) => void;
  setErrMsg: (msg: string) => void;
};

async function runActivityLoggerSubmit(params: SubmitActivityLoggerParams): Promise<void> {
  const {
    props: p,
    activityType,
    isPaviaOnlyActivity,
    paviaPlantSiteName,
    siteOrWell,
    locationCatalog,
    legacyAllowedSites,
    canManagePmLocations,
    selectedGensetId,
    leadOpId,
    crewOpIds,
    leadOpName,
    performedBySummary,
    shiftTypeId,
    areaCodeId,
    blockLot,
    startedHHMM,
    completedHHMM,
    notes,
    details,
    meterCalc,
    gpsLat,
    gpsLng,
    gpsAccuracyM,
    gpsSource,
    photos,
    hasSignature,
    sigCanvasRef,
    preparedSig,
    preparedSigTouched,
    isSample,
    joTatJustification,
    keepJobOrderOpen,
    draftKey,
    newLogIdRef,
    clearDraftTimer,
    revokeAllObjectUrls,
    setPhotos,
    setDraftRestoredAt,
    setSubmitting,
    setErrMsg,
  } = params;

  setErrMsg('');
  if (!activityType) {
    setErrMsg('Please select an activity type.');
    return;
  }
  if (isPaviaOnlyActivity && !isPaviaPlantSite(siteOrWell)) {
    setErrMsg('PAC & Polymer Dosing is applicable only at Pavia Plant.');
    return;
  }
  const siteCheck = validateSingleSavedLocation(siteOrWell, locationCatalog, {
    legacyAllowed:
      isPaviaOnlyActivity || activityType === DESLUDGING_ACTIVITY_TYPE
        ? [...legacyAllowedSites, paviaPlantSiteName]
        : legacyAllowedSites,
    canManage: canManagePmLocations,
  });
  if (!siteCheck.ok) {
    setErrMsg(siteCheck.error);
    return;
  }
  if (activityType === 'pressure_monitoring' && !locationCatalog.some(point =>
    point.name === siteCheck.value && point.is_active !== false && point.pressure_min_psi != null)) {
    setErrMsg('Select an active point configured in Pressure Monitor.');
    return;
  }
  const trackingFuel = activityType === 'genset_fuel_refill' ||
    (activityType === 'genset_monitoring' && details.genset.runMode !== 'skipped_ran_outage' &&
      (details.gensetInitialFuel || details.gensetFinalFuel || details.genset.runDurationMin));
  if (trackingFuel && !p.sampleOnly && !isSample) {
    const matches = findActiveGensetsAtFacilityRoot(p.gensets ?? [],siteCheck.value,locationCatalog);
    const unit = selectedGensetId ? p.gensets?.find(g => g.id === selectedGensetId)
      : matches.length === 1 ? matches[0] : undefined;
    if (!unit && !p.editingActivity) {
      setErrMsg('Select a registered genset so its tank balance can be tracked.');
      return;
    }
    const fuel = activityType === 'genset_fuel_refill' ? details.fuel.fuelType : details.genset.unitFuelType;
    if (unit && ['Diesel','Gasoline'].includes(unit.fuel_type) && unit.fuel_type !== fuel) {
      setErrMsg(`This genset uses ${unit.fuel_type}. Check the selected unit and fuel type.`);
      return;
    }
  }
  const detailProblem = validateActivityDetails({
    activityType,
    startedHHMM,
    completedHHMM,
    details,
    siteOrWell: siteCheck.value || siteOrWell,
  });
  if (detailProblem) {
    setErrMsg(detailProblem);
    return;
  }
  const gpsProblem = validateRequiredGps(gpsLat, gpsLng, p.editingActivity);
  if (gpsProblem) {
    setErrMsg(gpsProblem);
    return;
  }
  const isCompletingRealPm = Boolean(!p.editingActivity && p.linkedPmTask?.id && !p.sampleOnly && !isSample);
  if (isCompletingRealPm) {
    const pmPerformersCheck = buildPmActualPerformerIds(
      leadOpId,
      p.role === 'operator' && p.operatorId ? [...crewOpIds, p.operatorId] : crewOpIds,
    );
    if (pmPerformersCheck.length === 0) {
      setErrMsg('Select the Lead Operator or at least one crew member who actually performed this PM task.');
      return;
    }
  }

  setSubmitting(true);
  const sigData =
    activityType === 'meter_test' && hasSignature && sigCanvasRef.current
      ? sigCanvasRef.current.toDataURL('image/png')
      : null;

  const matchedLocation = resolveSavedLocation(locationCatalog, siteCheck.value);
  const resolvedLocationId = matchedLocation?.id ?? null;

  let resolvedGensetId: string | null = null;
  let resolvedGensetAssignedAt: string | null = null;
  if (GENSET_EVENT_ACTIVITY_TYPES.has(activityType) && p.gensets && p.gensets.length > 0) {
    const siteChoices = findActiveGensetsAtFacilityRoot(p.gensets, siteCheck.value, locationCatalog);
    const picked =
      (selectedGensetId ? p.gensets.find((g) => g.id === selectedGensetId) : undefined) ??
      (siteChoices.length === 1 ? siteChoices[0] : undefined);
    if (picked) {
      resolvedGensetId = picked.id;
      resolvedGensetAssignedAt = picked.assigned_at ?? p.gensetSnapshotAt ?? null;
    }
  } else if (selectedGensetId) {
    resolvedGensetId = selectedGensetId;
    resolvedGensetAssignedAt = p.gensets?.find((g) => g.id === selectedGensetId)?.assigned_at ?? p.gensetSnapshotAt ?? null;
  }

  // Shutdown/restoration logs say when it happened, which may be an earlier day than the one on screen.
  const isOutage = activityType === FACILITY_OUTAGE_ACTIVITY_TYPE;
  if (p.restoring && (!isOutage || details.outageEvent !== 'restoration' ||
      siteOrWell.trim().toLowerCase() !== p.restoring.site.trim().toLowerCase())) {
    setSubmitting(false);
    setErrMsg('Log a restoration at the selected facility. For other work, open a new log.');
    return;
  }
  const logDate = p.editingActivity?.activity_date || (isOutage && details.outageDate) || p.date;
  const timeError = (p.editingActivity || isSample ? null : lateEntryError(logDate, manilaTodayKey(), p.role))
    ?? (isOutage ? eventTimeError(toManilaTimestampIso(logDate, details.outageTime)) : null);
  if (timeError) {
    setSubmitting(false);
    setErrMsg(timeError);
    return;
  }

  if (p.restoring && Date.parse(toManilaTimestampIso(logDate, details.outageTime) ?? '') <= Date.parse(p.restoring.since)) {
    setSubmitting(false);
    setErrMsg('Restoration must be after the shutdown.');
    return;
  }
  const { payload, resolvedCompletedAt, effectiveIsSample } = buildActivitySubmitPayload({
    orgId: p.orgId,
    userId: p.userId,
    date: logDate,
    activityType,
    leadOpId,
    crewOpIds,
    leadOpName,
    performedBySummary,
    shiftTypeId,
    areaCodeId,
    siteOrWell: siteCheck.value,
    locationId: resolvedLocationId,
    gensetId: resolvedGensetId,
    gensetAssignedAt: resolvedGensetAssignedAt,
    blockLot,
    startedHHMM: isOutage ? '' : startedHHMM,
    completedHHMM: isOutage ? details.outageTime : completedHHMM,
    notes,
    details,
    meterCalc,
    gpsLat,
    gpsLng,
    gpsAccuracyM,
    gpsSource,
    photos,
    sigData,
    preparedSignatureData:
      p.editingActivity && p.editingActivity.prepared_signature_data === undefined && !preparedSigTouched && preparedSig === null
        ? undefined
        : preparedSig,
    isSample,
    sampleOnly: p.sampleOnly,
    editingActivity: p.editingActivity,
    linkedPmTask: p.linkedPmTask,
    linkedJobOrder: p.linkedJobOrder,
  });

  if (p.restoring) payload.details.shutdownActivityId = p.restoring.activityId;
  if (!effectiveIsSample && p.linkedJobOrder?.id && !keepJobOrderOpen) {
    const joDateErr = validateJobOrderCompletedAt(resolvedCompletedAt, p.linkedJobOrder.created_at);
    if (joDateErr) {
      setSubmitting(false);
      setErrMsg(joDateErr);
      return;
    }
  }

  const trimmedTat = joTatJustification.trim() || null;
  const capturedAtIso = new Date().toISOString();
  const newLogId = p.editingActivity ? null : newLogIdRef.current || (newLogIdRef.current = newClientId());
  const offlinePayload: ActivitySubmitPayload & { id?: string; created_at?: string } = {
    ...payload,
    ...(newLogId ? { id: newLogId, created_at: capturedAtIso } : {}),
    ...(p.editingActivity
      ? { status: p.editingActivity.status === 'flagged' ? 'submitted' : p.editingActivity.status }
      : {}),
    ...(p.linkedJobOrder?.id && trimmedTat ? { tat_justification: trimmedTat } : {}),
    ...(p.linkedJobOrder?.id && keepJobOrderOpen ? { keep_job_order_open: true } : {}),
  };
  const queueOpts = {
    editingId: p.editingActivity?.id ?? null,
    expectedUpdatedAt: p.editingActivity?.updated_at ?? null,
  };

  const buildOfflineActivityRow = (): DailyActivityRow => ({
    id: `offline-${Date.now()}`,
    ...payload,
    verified_by: null,
    verified_at: null,
    review_note: null,
    photos_purged_at: null,
    created_at: capturedAtIso,
    updated_at: capturedAtIso,
  });

  const queueOffline = async () => {
    if (!p.onQueuedOffline) return false;
    await p.onQueuedOffline(offlinePayload, queueOpts);
    clearDraftTimer();
    if (draftKey) void deleteActivityDraft(draftKey);
    revokeAllObjectUrls();
    setDraftRestoredAt(null);
    setSubmitting(false);
    p.onSaved(buildOfflineActivityRow(), { offline: true });
    p.onClose();
    return true;
  };

  if (!navigator.onLine && (await queueOffline())) return;

  try {
    let uploadedBlobIds: string[] = [];

    if (payload.photo_urls.some((u) => u.startsWith('data:') || u.startsWith(OFFLINE_BLOB_PREFIX))) {
      const upRes = await uploadPendingActivityPhotos(p.orgId, photos, effectiveIsSample);
      uploadedBlobIds = upRes.uploadedBlobIds;
      setPhotos(upRes.ready);
      const photoUrls = upRes.ready.map((ph) => ph.url);
      const photoPaths = upRes.ready.map((ph) => ph.storagePath).filter((path): path is string => Boolean(path));
      payload.photo_urls = photoUrls;
      payload.photo_storage_paths = photoPaths;
      offlinePayload.photo_urls = photoUrls;
      offlinePayload.photo_storage_paths = photoPaths;
      if (upRes.uploadFailure) {
        if (await queueOffline()) return;
        setSubmitting(false);
        setErrMsg(`Photo upload failed: ${upRes.uploadFailure}. Try again, or remove the photo.`);
        return;
      }
    }

    const result = await persistActivitySubmission({
      payload,
      resolvedCompletedAt,
      trimmedTat,
      sigData,
      newLogId,
      effectiveIsSample,
      role: p.role,
      operatorId: p.operatorId,
      leadOpId,
      crewOpIds,
      date: logDate,
      activityType,
      notes,
      editingActivity: p.editingActivity,
      linkedPmTask: p.linkedPmTask,
      linkedJobOrder: p.linkedJobOrder,
      keepJobOrderOpen,
      pmActivityTypes: p.pmActivityTypes,
    });

    clearDraftTimer();
    if (draftKey) void deleteActivityDraft(draftKey);
    if (uploadedBlobIds.length > 0) void deleteOfflinePhotoBlobs(uploadedBlobIds);
    revokeAllObjectUrls();
    setDraftRestoredAt(null);
    setSubmitting(false);
    if (result.isEdit) {
      p.onSaved(result.savedRow);
    } else {
      p.onSaved(result.savedRow, {
        tatJustification: trimmedTat,
        completedByIds: result.pmPerformers,
        pmUpdateFailed: result.pmUpdateFailed,
        linkedWarning: result.linkedWarning,
        keptJobOrderOpen: keepJobOrderOpen,
      });
    }
    p.onClose();
  } catch (err: unknown) {
    const message = getErrorMessage(err, 'Save failed');
    const looksOffline = !navigator.onLine || isNetworkErrorMessage(message);
    if (looksOffline && (await queueOffline())) return;
    setSubmitting(false);
    setErrMsg(message);
  }
}

/**
 * Save the logger form. Anything that throws outside the inner try/catch (building the payload, or the
 * offline queue failing because browser storage is full or blocked) must still release the form,
 * otherwise "Saving…" stays on screen and the operator cannot retry.
 */
export async function submitActivityLoggerForm(params: SubmitActivityLoggerParams): Promise<void> {
  try {
    await runActivityLoggerSubmit(params);
  } catch (err: unknown) {
    params.setSubmitting(false);
    params.setErrMsg(getErrorMessage(err, 'Save failed'));
  }
}
