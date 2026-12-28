'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collectSavedActivityStoragePaths } from '@/lib/activity-media';
import type { GpsSource } from '@/lib/gps-accuracy';
import {
  calcDurationMinutes,
  currentManilaHHMM,
  INITIAL_ACTIVITY_DETAIL_FIELDS,
  mergeActivityDetailDefaults,
  type ActivityDetailFieldsState,
} from '@/lib/activity-logger-details';
import { newClientId } from '@/lib/offline-sync-core';
import { buildActivityDraftKey, loadActivityDraft, saveActivityDraft } from '@/lib/offline-queue';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import type { ActivityPhotoEntry } from '@/components/ActivityMediaCapture';
import {
  MAX_ACTIVITY_PHOTOS,
  type ActivityLoggerModalProps,
  type ActivitySubmitPayload,
  type LoggerArea,
  type LoggerAssignment,
  type LoggerOperator,
  type LoggerShift,
} from './activity-logger/types';
import {
  computeEditFormHydration,
  computeMeterCalcFromDetails,
  computeNewFormDefaults,
  hydrateDraftPhotoEntries,
  partitionCrewOperators,
} from './activity-logger/hydration';
import {
  cleanupDraftPhotosAndRecords,
  removeActivityPhotoEntry,
  uploadActivityPhotosBatch,
} from './activity-logger/photo-handlers';
import { submitActivityLoggerForm } from './activity-logger/submit-handler';
import { useActivityLoggerLocations } from './activity-logger/useActivityLoggerLocations';
import { shouldKeepJobOrderOpenByDefault } from '@/lib/job-order-attempts';

export {
  MAX_ACTIVITY_PHOTOS,
  type ActivityLoggerModalProps,
  type ActivitySubmitPayload,
  type LoggerArea,
  type LoggerAssignment,
  type LoggerOperator,
  type LoggerShift,
};

/** Manages state, edit hydration, GPS/photo capture, validation, and online/offline submission for ActivityLoggerModal. */
export function useActivityLoggerForm(p: ActivityLoggerModalProps) {
  const stationAreas = useMemo(() => {
    const onlyStations = p.areas.filter((a) => a.category === 'station');
    return onlyStations.length > 0
      ? onlyStations
      : p.areas.filter((a) => a.category !== 'leave' && a.category !== 'rest' && a.category !== 'holiday');
  }, [p.areas]);

  const shiftBy = useMemo(() => new Map(p.shifts.map((s) => [s.id, s])), [p.shifts]);
  const asgByOp = useMemo(() => new Map(p.assignments.map((a) => [a.operator_id, a])), [p.assignments]);
  const stationIdSet = useMemo(() => new Set(stationAreas.map((a) => a.id)), [stationAreas]);

  const [activityType, setActivityType] = useState<string>('pump_monitoring');
  const [leadOpId, setLeadOpId] = useState<string>('');
  const [crewOpIds, setCrewOpIds] = useState<string[]>([]);
  const [showAllOps, setShowAllOps] = useState(false);
  const [shiftTypeId, setShiftTypeId] = useState<string>('');
  const [areaCodeId, setAreaCodeId] = useState<string>('');
  const [areaTouched, setAreaTouched] = useState(false);
  const [siteOrWell, setSiteOrWell] = useState<string>('');
  const [selectedGensetId, setSelectedGensetId] = useState<string>('');
  const [legacyAllowedSites, setLegacyAllowedSites] = useState<string[]>([]);
  const [blockLot, setBlockLot] = useState<string>('');
  const [startedHHMM, setStartedHHMM] = useState<string>('');
  const [completedHHMM, setCompletedHHMM] = useState<string>(currentManilaHHMM());
  const [notes, setNotes] = useState<string>('');

  const [gpsLat, setGpsLat] = useState<number | null>(null);
  const [gpsLng, setGpsLng] = useState<number | null>(null);
  const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
  const [gpsSource, setGpsSource] = useState<GpsSource | null>(null);

  const [photos, setPhotos] = useState<ActivityPhotoEntry[]>([]);
  const [savedBytesTotal, setSavedBytesTotal] = useState(0);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [details, setDetails] = useState<ActivityDetailFieldsState>(INITIAL_ACTIVITY_DETAIL_FIELDS);

  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sigDrawingRef = useRef(false);
  const [hasSignature, setHasSignature] = useState(false);
  const [preparedSig, setPreparedSig] = useState<string | null>(p.userSignatureData ?? null);
  const [preparedSigTouched, setPreparedSigTouched] = useState(false);

  const handlePreparedSigChange = useCallback((next: string | null) => {
    setPreparedSig(next);
    setPreparedSigTouched(true);
  }, []);

  useEffect(() => {
    if (!preparedSigTouched && !p.editingActivity) setPreparedSig(p.userSignatureData ?? null);
  }, [p.userSignatureData, p.editingActivity, preparedSigTouched]);

  useEffect(() => {
    const onSigUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ signatureData?: string | null }>).detail;
      if (!preparedSigTouched) setPreparedSig(detail?.signatureData ?? null);
    };
    window.addEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
    return () => window.removeEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
  }, [preparedSigTouched]);

  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [joTatJustification, setJoTatJustification] = useState('');
  const [keepJoOpenOverride, setKeepJoOpenOverride] = useState<boolean | null>(null);
  const keepJobOrderOpen = keepJoOpenOverride ?? shouldKeepJobOrderOpenByDefault(activityType, details.equipmentRepair.statusAfterRepair);
  const [isSample, setIsSample] = useState(Boolean(p.sampleOnly));
  const [openAtMs, setOpenAtMs] = useState(0);
  const [openSeq, setOpenSeq] = useState(0);
  const [freshSeq, setFreshSeq] = useState(0);
  const [draftRestoredAt, setDraftRestoredAt] = useState<string | null>(null);
  const [initialSnapshot, setInitialSnapshot] = useState('');
  const initPhaseRef = useRef<'closed' | 'init' | 'capture' | 'settled'>('closed');
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const draftGenRef = useRef(0);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipDraftRestoreRef = useRef(false);
  const lastSavedPhotoCountRef = useRef(0);
  const savedLogStoragePaths = useMemo(
    () => collectSavedActivityStoragePaths(p.editingActivity),
    [p.editingActivity],
  );

  const loc = useActivityLoggerLocations({
    p, stationAreas, activityType, setActivityType, areaCodeId, setAreaCodeId,
    areaTouched, siteOrWell, setSiteOrWell, selectedGensetId, legacyAllowedSites,
    setBlockLot, details, setDetails,
  });

  const clearDraftTimer = useCallback(() => {
    draftGenRef.current += 1;
    if (autosaveTimerRef.current !== null) {
      clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }, []);

  const trackObjectUrl = useCallback((blob: Blob): string => {
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return '';
    const u = URL.createObjectURL(blob);
    objectUrlsRef.current.add(u);
    return u;
  }, []);

  const revokeAllObjectUrls = useCallback(() => {
    if (typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') {
      objectUrlsRef.current.clear();
      return;
    }
    for (const u of objectUrlsRef.current) URL.revokeObjectURL(u);
    objectUrlsRef.current.clear();
  }, []);

  useEffect(() => revokeAllObjectUrls, [revokeAllObjectUrls]);

  const draftKey = useMemo(
    () =>
      p.userId
        ? buildActivityDraftKey({
            userId: p.userId,
            editingId: p.editingActivity?.id,
            linkedPmTaskId: p.linkedPmTask?.id,
            linkedJobOrderId: p.linkedJobOrder?.id,
          }) + (p.restoring ? ':restore:' + p.restoring.activityId : '') + (p.initialPlantMeterKey ? `:${p.initialPlantMeterKey}` : '')
        : '',
    [p.userId, p.editingActivity?.id, p.linkedPmTask?.id, p.linkedJobOrder?.id, p.initialPlantMeterKey, p.restoring],
  );
  const newLogIdRef = useRef('');
  const initCtxRef = useRef({ p, asgByOp, stationAreas, stationIdSet, resetParsedAccount: loc.resetParsedAccount });
  initCtxRef.current = { p, asgByOp, stationAreas, stationIdSet, resetParsedAccount: loc.resetParsedAccount };

  const leadOpName = useMemo(
    () => p.operators.find((o) => o.id === leadOpId)?.full_name ?? '',
    [p.operators, leadOpId],
  );

  const performedBySummary = useMemo(() => {
    const opNameById = new Map(p.operators.map((o) => [o.id, o.full_name]));
    const names: string[] = [];
    if (leadOpId && opNameById.get(leadOpId)) names.push(opNameById.get(leadOpId)!);
    for (const id of crewOpIds) {
      const n = id !== leadOpId ? opNameById.get(id) : undefined;
      if (n) names.push(n);
    }
    return names.join(', ');
  }, [p.operators, leadOpId, crewOpIds]);

  // Initialize defaults whenever modal opens
  useEffect(() => {
    if (!p.open) {
      clearDraftTimer();
      setDraftRestoredAt(null);
      revokeAllObjectUrls();
      return;
    }
    initPhaseRef.current = 'init';
    newLogIdRef.current = newClientId();
    setOpenSeq((n) => n + 1);
    setDraftRestoredAt(null);
    lastSavedPhotoCountRef.current = 0;
    revokeAllObjectUrls();
    const { p: props, asgByOp: asgMap, stationAreas: stAreas, stationIdSet: stIdSet, resetParsedAccount } = initCtxRef.current;
    setErrMsg('');
    setJoTatJustification('');
    setIsSample(props.editingActivity ? Boolean(props.editingActivity.is_sample) : Boolean(props.sampleOnly));
    setOpenAtMs(Date.now());
    setSavedBytesTotal(0);
    setHasSignature(false);
    setPreparedSigTouched(false);
    setPreparedSig(
      props.editingActivity
        ? props.editingActivity.prepared_signature_data !== undefined
          ? (props.editingActivity.prepared_signature_data ?? null)
          : (props.userSignatureData ?? null)
        : (props.userSignatureData ?? null),
    );
    resetParsedAccount();

    if (props.editingActivity) {
      const h = computeEditFormHydration(props.editingActivity);
      setActivityType(h.activityType);
      setLeadOpId(h.leadOpId);
      setCrewOpIds(h.crewOpIds);
      setShiftTypeId(h.shiftTypeId);
      setAreaCodeId(h.areaCodeId);
      setAreaTouched(true);
      setSiteOrWell(h.siteOrWell);
      setLegacyAllowedSites(h.legacyAllowedSites);
      setSelectedGensetId(h.selectedGensetId);
      setBlockLot(h.blockLot);
      setNotes(h.notes);
      setGpsLat(h.gpsLat);
      setGpsLng(h.gpsLng);
      setGpsAccuracyM(h.gpsAccuracyM);
      setGpsSource(h.gpsSource);
      setPhotos(h.photos);
      setStartedHHMM(h.startedHHMM);
      setCompletedHHMM(h.completedHHMM);
      setDetails(h.details);
      return;
    }

    const d = computeNewFormDefaults(props, asgMap, stAreas, stIdSet, loc.paviaPlantSiteName);
    setGpsLat(null);
    setGpsLng(null);
    setGpsAccuracyM(null);
    setGpsSource(null);
    setPhotos([]);
    setStartedHHMM('');
    setCompletedHHMM(currentManilaHHMM());
    setNotes('');
    setActivityType(d.activityType);
    setLeadOpId(d.leadOpId);
    setCrewOpIds(d.crewOpIds);
    setShiftTypeId(d.shiftTypeId);
    setAreaCodeId(d.areaCodeId);
    setAreaTouched(d.areaTouched);
    setSiteOrWell(d.siteOrWell);
    setSelectedGensetId('');
    setLegacyAllowedSites(d.legacyAllowedSites);
    setBlockLot(d.blockLot);
    setDetails(d.details);
    setKeepJoOpenOverride(null);

    setTimeout(() => {
      const cv = sigCanvasRef.current;
      if (cv) cv.getContext('2d')?.clearRect(0, 0, cv.width, cv.height);
    }, 50);

    const shouldSkipDraft = skipDraftRestoreRef.current;
    skipDraftRestoreRef.current = false;
    const restoreGen = ++draftGenRef.current;
    if (!shouldSkipDraft && draftKey && props.userId) {
      void loadActivityDraft(draftKey, props.userId).then(async (draft) => {
        if (!draft || draftGenRef.current !== restoreGen || !initCtxRef.current.p.open) return;
        const hydratedPhotos = await hydrateDraftPhotoEntries(draft.photos ?? [], trackObjectUrl);
        if (draftGenRef.current !== restoreGen || !initCtxRef.current.p.open) return;
        if (draft.newLogId && !props.editingActivity) newLogIdRef.current = draft.newLogId;
        setActivityType(draft.activityType);
        setLeadOpId(draft.leadOpId);
        setCrewOpIds(draft.crewOpIds);
        setShiftTypeId(draft.shiftTypeId);
        setAreaCodeId(draft.areaCodeId);
        setAreaTouched(true);
        setSiteOrWell(draft.siteOrWell);
        setBlockLot(draft.blockLot);
        setStartedHHMM(draft.startedHHMM);
        setCompletedHHMM(draft.completedHHMM);
        setNotes(draft.notes);
        setGpsLat(draft.gpsLat);
        setGpsLng(draft.gpsLng);
        setGpsAccuracyM(draft.gpsAccuracyM);
        setGpsSource(draft.gpsSource);
        setPhotos(hydratedPhotos);
        lastSavedPhotoCountRef.current = hydratedPhotos.length;
        setDetails(mergeActivityDetailDefaults(draft.details));
        setJoTatJustification(draft.joTatJustification);
        setIsSample(draft.isSample);
        setDraftRestoredAt(draft.savedAt);
      });
    }
  }, [p.open, p.editingActivity?.id, p.linkedPmTask?.id, p.linkedJobOrder?.id, p.initialActivityType, p.initialSiteOrWell, p.initialLeadOperatorId, loc.paviaPlantSiteName, freshSeq, draftKey, clearDraftTimer, revokeAllObjectUrls, trackObjectUrl]);

  useEffect(() => {
    if (!p.open || !leadOpId) return;
    const asg = asgByOp.get(leadOpId);
    if (asg?.shift_type_id) setShiftTypeId(asg.shift_type_id);
    if (!areaTouched && asg?.area_code_id && stationIdSet.has(asg.area_code_id)) setAreaCodeId(asg.area_code_id);
    setCrewOpIds((prev) => prev.filter((id) => id !== leadOpId));
  }, [leadOpId, p.open, asgByOp, stationIdSet, areaTouched]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        activityType, leadOpId, crewOpIds, shiftTypeId, areaCodeId, siteOrWell, blockLot,
        startedHHMM, completedHHMM, notes, gpsLat, gpsLng,
        photoKeys: photos.map((ph) => ph.storagePath ?? ph.url),
        details, hasSignature, joTatJustification, isSample,
      }),
    [activityType, leadOpId, crewOpIds, shiftTypeId, areaCodeId, siteOrWell, blockLot, startedHHMM, completedHHMM, notes, gpsLat, gpsLng, photos, details, hasSignature, joTatJustification, isSample],
  );

  useEffect(() => {
    if (!p.open) {
      initPhaseRef.current = 'closed';
      setInitialSnapshot('');
      return;
    }
    if (initPhaseRef.current === 'init') {
      initPhaseRef.current = 'capture';
      return;
    }
    if (initPhaseRef.current === 'capture') {
      initPhaseRef.current = 'settled';
      setInitialSnapshot(currentSnapshot);
    }
  }, [p.open, currentSnapshot, openSeq]);

  useEffect(() => {
    if (!p.open || activityType !== 'backwash') return;
    const computed = calcDurationMinutes(startedHHMM, completedHHMM);
    setDetails((prev) => (prev.backwashDurationMin === computed ? prev : { ...prev, backwashDurationMin: computed }));
  }, [p.open, activityType, startedHHMM, completedHHMM]);

  const isDirty = Boolean(initialSnapshot) && initPhaseRef.current === 'settled' && currentSnapshot !== initialSnapshot;

  useEffect(() => {
    if (!p.open || !draftKey || !p.userId || initPhaseRef.current !== 'settled' || submitting) return;
    if (!isDirty && !draftRestoredAt) return;
    const photosChanged = photos.length !== lastSavedPhotoCountRef.current;
    lastSavedPhotoCountRef.current = photos.length;
    const delayMs = photosChanged ? 0 : 400;
    const saveGen = draftGenRef.current;
    const timer = setTimeout(() => {
      autosaveTimerRef.current = null;
      if (draftGenRef.current !== saveGen) return;
      void saveActivityDraft({
        draftKey, ownerUserId: p.userId, savedAt: new Date().toISOString(),
        newLogId: p.editingActivity ? null : newLogIdRef.current,
        activityType, leadOpId, crewOpIds, shiftTypeId, areaCodeId, siteOrWell, blockLot,
        startedHHMM, completedHHMM, notes, gpsLat, gpsLng, gpsAccuracyM, gpsSource,
        photos: photos.map((ph) => ({ url: ph.url, storagePath: ph.storagePath })),
        details, joTatJustification, isSample,
      });
    }, delayMs);
    autosaveTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (autosaveTimerRef.current === timer) autosaveTimerRef.current = null;
    };
  }, [
    p.open, p.userId, p.editingActivity, draftKey, submitting, isDirty, draftRestoredAt,
    activityType, leadOpId, crewOpIds, shiftTypeId, areaCodeId, siteOrWell, blockLot,
    startedHHMM, completedHHMM, notes, gpsLat, gpsLng, gpsAccuracyM, gpsSource,
    photos, details, joTatJustification, isSample,
  ]);

  const { sameShiftOps, otherOps } = useMemo(
    () => partitionCrewOperators(p.operators, leadOpId, asgByOp, shiftBy, areaCodeId, shiftTypeId),
    [p.operators, leadOpId, asgByOp, shiftBy, areaCodeId, shiftTypeId],
  );

  const meterCalc = useMemo(() => computeMeterCalcFromDetails(details), [details]);

  function toggleCrew(id: string) {
    setCrewOpIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function handleGpsChange(fix: { lat: number | null; lng: number | null; accuracyM: number | null; source: GpsSource | null }) {
    setGpsLat(fix.lat); setGpsLng(fix.lng); setGpsAccuracyM(fix.accuracyM); setGpsSource(fix.source);
  }

  function handleRemovePhoto(idx: number) {
    removeActivityPhotoEntry(photos[idx], savedLogStoragePaths, objectUrlsRef.current);
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
  }

  async function discardDraft() {
    clearDraftTimer();
    const currentPhotos = photos;
    setPhotos([]);
    revokeAllObjectUrls();
    setDraftRestoredAt(null);
    await cleanupDraftPhotosAndRecords(currentPhotos, savedLogStoragePaths, draftKey);
  }

  async function startFreshDraft() {
    await discardDraft();
    skipDraftRestoreRef.current = true;
    setFreshSeq((n) => n + 1);
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const remaining = MAX_ACTIVITY_PHOTOS - photos.length;
    if (remaining <= 0) {
      setErrMsg(`Maximum ${MAX_ACTIVITY_PHOTOS} photos allowed per activity.`);
      e.target.value = '';
      return;
    }
    const uploadGen = draftGenRef.current;
    setUploadingPhoto(true);
    setErrMsg(
      files.length > remaining
        ? `Only ${remaining} more photo${remaining === 1 ? '' : 's'} can be added (max ${MAX_ACTIVITY_PHOTOS} per activity).`
        : '',
    );
    const result = await uploadActivityPhotosBatch({
      files, remaining, orgId: p.orgId, userId: p.userId,
      isSample: Boolean(p.sampleOnly || isSample),
      savedLogStoragePaths, trackObjectUrl,
      isStale: () => draftGenRef.current !== uploadGen,
      onError: setErrMsg,
    });
    if (!result.aborted) {
      if (result.added.length > 0) setPhotos((prev) => [...prev, ...result.added]);
      if (result.totalSaved > 0) setSavedBytesTotal((prev) => prev + result.totalSaved);
    }
    setUploadingPhoto(false);
    e.target.value = '';
  }

  async function handleSubmit(e: React.FormEvent, linkedPmTask: ActivityLoggerModalProps['linkedPmTask'] = p.linkedPmTask) {
    e.preventDefault();
    await submitActivityLoggerForm({
      props: { ...p, linkedPmTask }, activityType, isPaviaOnlyActivity: loc.isPaviaOnlyActivity,
      paviaPlantSiteName: loc.paviaPlantSiteName, siteOrWell,
      locationCatalog: loc.locationCatalog, legacyAllowedSites,
      canManagePmLocations: loc.canManagePmLocations, selectedGensetId,
      leadOpId, crewOpIds, leadOpName, performedBySummary, shiftTypeId, areaCodeId,
      blockLot, startedHHMM, completedHHMM, notes, details, meterCalc,
      gpsLat, gpsLng, gpsAccuracyM, gpsSource, photos, hasSignature, sigCanvasRef,
      preparedSig, preparedSigTouched, isSample, joTatJustification, keepJobOrderOpen, draftKey,
      newLogIdRef, clearDraftTimer, revokeAllObjectUrls, setPhotos, setDraftRestoredAt,
      setSubmitting, setErrMsg,
    });
  }

  return {
    stationAreas, activityType, setActivityType: loc.handleActivityTypeChange, leadOpId, setLeadOpId, crewOpIds, setCrewOpIds, showAllOps, setShowAllOps,
    shiftTypeId, setShiftTypeId, areaCodeId, setAreaCodeId, setAreaTouched, siteOrWell, setSiteOrWell: loc.handleSiteOrWellChange,
    isGensetEvent: loc.isGensetEvent, gensetChoices: loc.gensetChoices, gensetSiteMatches: loc.gensetSiteMatches,
    effectiveGensetId: loc.effectiveGensetId, setSelectedGensetId,
    isPaviaOnlyActivity: loc.isPaviaOnlyActivity, paviaPlantSiteName: loc.paviaPlantSiteName,
    locationCatalog: loc.activityLocationCatalog, accountQuickSites: loc.accountQuickSites,
    legacyAllowedSites, canManagePmLocations: loc.canManagePmLocations,
    maxPmLocationSortOrder: loc.maxPmLocationSortOrder, handlePmLocationAdded: loc.handlePmLocationAdded,
    blockLot, setBlockLot, startedHHMM, setStartedHHMM, completedHHMM, setCompletedHHMM, notes, setNotes,
    gpsLat, gpsLng, gpsAccuracyM, gpsSource, handleGpsChange, photos, savedBytesTotal, uploadingPhoto,
    handlePhotoUpload, handleRemovePhoto, details, setDetails, sigCanvasRef, sigDrawingRef, setHasSignature,
    preparedSig, handlePreparedSigChange,
    submitting, errMsg, joTatJustification, setJoTatJustification, keepJobOrderOpen, setKeepJoOpenOverride, isSample, setIsSample, openAtMs, isDirty,
    draftRestoredAt, discardDraft, startFreshDraft,
    leadOpName, performedBySummary, sameShiftOps, otherOps, meterCalc, toggleCrew, handleSubmit,
  };
}
