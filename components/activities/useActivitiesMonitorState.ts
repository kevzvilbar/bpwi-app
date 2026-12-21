'use client';
import {currentMeterType} from '@/lib/meter-registry';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { subscribeVisibilityAwareChannel } from '@/lib/supabase/realtime';
import { deleteDailyActivityRow, updateActivityPhotoHold } from '@/lib/activity-ops-api';
import { resolvePmCreditedOperators } from '@/lib/pm-credit';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { RouteBaseRow } from '@/lib/route-bases';
import { ACTIVITY_BY_ID, type DailyActivityRow, type JobOrderRow, type ShiftHandoverRow } from '@/lib/activity-types';
import { canVerifyActivityRow } from '@/lib/sample-logs';
import { applyActivityReviewToJobOrders, isOpenJobOrderStatus } from '@/lib/job-order-reopen';
import { NAV_TAB_SYNC_EVENT, type ActivitiesTabId } from '@/lib/navigation';
import { resolveActivityReviewer } from '@/lib/activity-report-parameters';
import type { LinkedJobOrder } from '@/components/ActivityLoggerModal';
import type { ActivityStatusFilter } from '@/components/activities/ActivityStatusChips';
import { useReviewQueue } from '@/components/activities/useReviewQueue';
import { inReviewWindow, isRevisedLog, sortForReview } from '@/lib/activity-review-queue';
import { useActivityRowGestures } from '@/components/activities/useActivityRowGestures';
import { useDetailReviewQueue } from '@/components/activities/useDetailReviewQueue';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import { updateActivitiesVerification, updateActivityVerification as updateActivityVerificationRow } from '@/lib/activity-verification-api';
import { applyRealtimeRecord, type ActivitiesMonitorProps, type PrintPreviewState, type VerifyUndoToastState } from './monitor-types';

export const MATRIX_PREVIEW_COUNT = 4;

export function useActivitiesMonitorState(p: ActivitiesMonitorProps) {
  const router = useRouter();
  const sb = useMemo(() => supabaseBrowser(), []);

  const [tab, setTab] = useState<ActivitiesTabId>(p.initialTab ?? 'monitor');
  const [activities, setActivities] = useState<DailyActivityRow[]>(p.activities);
  const [mySignature, setMySignature] = useState<string | null>(p.userSignatureData ?? null);
  const paviaTodayDone = p.paviaTodayReadingLogged ?? true;
  const canLogPaviaReadings = p.canLogActivity || p.isAdmin || p.role === 'manager';

  useEffect(() => setMySignature(p.userSignatureData ?? null), [p.userSignatureData]);

  useEffect(() => {
    const onSigUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ signatureData?: string | null }>).detail;
      setMySignature(detail?.signatureData ?? null);
    };
    window.addEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
    return () => window.removeEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
  }, []);

  useEffect(() => {
    if (p.initialTab) setTab(p.initialTab);
  }, [p.initialTab]);

  function handleTabChange(nextTab: ActivitiesTabId) {
    setTab(nextTab);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (nextTab === 'monitor') params.delete('tab');
      else params.set('tab', nextTab);
      const qs = params.toString();
      window.history.replaceState(null, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
      window.dispatchEvent(new Event(NAV_TAB_SYNC_EVENT));
    }
  }

  function navigateDate(nextDate: string) {
    const params = new URLSearchParams({ d: nextDate });
    if (tab !== 'monitor') params.set('tab', tab);
    router.push(`/activities?${params.toString()}`);
  }

  const [jobOrders, setJobOrders] = useState<JobOrderRow[]>(p.jobOrders);
  const [handovers, setHandovers] = useState<ShiftHandoverRow[]>(p.handovers);
  const [pmLocations, setPmLocations] = useState<PmLocationRow[]>(p.pmLocations ?? []);
  const [routeBases, setRouteBases] = useState<RouteBaseRow[]>(p.routeBases ?? []);

  useEffect(() => setPmLocations(p.pmLocations ?? []), [p.pmLocations]);
  useEffect(() => setRouteBases(p.routeBases ?? []), [p.routeBases]);

  const [filterAreaId, setFilterAreaId] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterOpId, setFilterOpId] = useState(p.initialOpId ?? '');
  const [filterStatus, setFilterStatus] = useState<ActivityStatusFilter>('all');
  const [activityView, setActivityView] = useState<'list' | 'cards'>('list');
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [matrixExpanded, setMatrixExpanded] = useState(false);

  const [loggerOpen, setLoggerOpen] = useState(Boolean(p.openPressure));
  const [loggerLeadOpId, setLoggerLeadOpId] = useState<string | null>(null);
  const [linkedJoForLog, setLinkedJoForLog] = useState<LinkedJobOrder | null>(null);
  const [editingActivity, setEditingActivity] = useState<DailyActivityRow | null>(null);

  const [printState, setPrintState] = useState<PrintPreviewState | null>(null);
  const [flaggingId, setFlaggingId] = useState<string | null>(null);
  const [flagReason, setFlagReason] = useState('');
  const [pendingDeleteAct, setPendingDeleteAct] = useState<DailyActivityRow | null>(null);
  const [deletingAct, setDeletingAct] = useState(false);
  const [paviaReminderDismissed, setPaviaReminderDismissed] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusedRowIdx, setFocusedRowIdx] = useState<number>(-1);
  const [bulkVerifying, setBulkVerifying] = useState(false);
  const [verifyUndoToast, setVerifyUndoToast] = useState<VerifyUndoToastState | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSuccess = useCallback((text: string) => setBanner({ tone: 'ok', text }), []);
  const showError = useCallback((text: string) => setBanner({ tone: 'danger', text }), []);
  const handleExternalBannerMsg = useCallback((msg: string) => {
    if (!msg) {
      setBanner(null);
      return;
    }
    const clean = msg.replace(/^✓\s*/, '');
    const isErr = /could not|failed|error|unable/i.test(clean) && !msg.startsWith('✓');
    setBanner({ tone: isErr ? 'danger' : 'ok', text: clean });
  }, []);

  useEffect(() => () => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
  }, []);

  const [joFilter, setJoFilter] = useState<'open' | 'submitted' | 'completed' | 'all'>('open');
  const canLogHandover = Boolean(p.canLogActivity || p.canLogSampleActivity);

  useEffect(() => setActivities(p.activities), [p.activities]);
  useEffect(() => setJobOrders(p.jobOrders), [p.jobOrders]);
  useEffect(() => setHandovers(p.handovers), [p.handovers]);

  useEffect(() => {
    return subscribeVisibilityAwareChannel({
      sb,
      channelName: 'bpwi-activities-hub',
      onReconnect: () => router.refresh(),
      listeners: [
        { table: 'daily_activities', onEvent: (pl) => applyRealtimeRecord(setActivities, pl, (rec) => rec.activity_date === p.date || inReviewWindow(rec.activity_date, p.today)) },
        { table: 'job_orders', onEvent: (pl) => applyRealtimeRecord(setJobOrders, pl) },
        { table: 'shift_handovers', onEvent: (pl) => applyRealtimeRecord(setHandovers, pl) },
      ],
    });
  }, [sb, p.date, p.today, router]);

  useEffect(() => {
    const onSynced = (ev: Event) => {
      const rows = (ev as CustomEvent<{ rows?: DailyActivityRow[] }>).detail?.rows;
      if (!Array.isArray(rows) || rows.length === 0) return;
      const forDate = rows.filter((r) => r.activity_date === p.date);
      if (forDate.length === 0) return;
      setActivities((prev) => {
        let next = prev;
        for (const row of forDate) {
          next = next.some((x) => x.id === row.id) ? next.map((x) => (x.id === row.id ? row : x)) : [row, ...next];
        }
        return next;
      });
      showSuccess(`Synced ${forDate.length} offline activity log${forDate.length === 1 ? '' : 's'}.`);
    };
    window.addEventListener('bpwi-offline-activity-synced', onSynced);
    return () => window.removeEventListener('bpwi-offline-activity-synced', onSynced);
  }, [p.date, showSuccess]);

  const opBy = useMemo(() => new Map(p.operators.map((o) => [o.id, o])), [p.operators]);
  const profileById = useMemo(() => new Map((p.profiles ?? []).map((u) => [u.id, u])), [p.profiles]);
  const shiftBy = useMemo(() => new Map(p.shifts.map((s) => [s.id, s])), [p.shifts]);
  const areaBy = useMemo(() => new Map(p.areas.map((a) => [a.id, a])), [p.areas]);
  const standbyByOp = useMemo(() => new Map(p.standby.map((s) => [s.operator_id, s.standby_type])), [p.standby]);
  const stationAreas = useMemo(() => {
    const st = p.areas.filter((a) => a.category === 'station');
    return st.length > 0 ? st : p.areas.filter((a) => a.category !== 'leave' && a.category !== 'rest' && a.category !== 'holiday');
  }, [p.areas]);

  const dateAssignments = useMemo(() => p.assignments.filter((a) => a.schedule_date === p.date), [p.assignments, p.date]);
  const dateAsgByOp = useMemo(() => new Map(dateAssignments.map((a) => [a.operator_id, a])), [dateAssignments]);

  const dateActivities = useMemo(() => {
    const onDate = activities.filter((a) => a.activity_date === p.date);
    if (p.canVerifyActivity) return onDate;
    return onDate.filter(
      (a) =>
        (p.userId && a.logged_by === p.userId) ||
        (p.operatorId && (a.lead_operator_id === p.operatorId || (a.crew_operator_ids ?? []).includes(p.operatorId))),
    );
  }, [activities, p.date, p.canVerifyActivity, p.userId, p.operatorId]);

  const dutyMatrix = useMemo(() => {
    return p.operators
      .map((op) => {
        const asg = dateAsgByOp.get(op.id);
        const shift = asg?.shift_type_id ? shiftBy.get(asg.shift_type_id) : undefined;
        const area = asg?.area_code_id ? areaBy.get(asg.area_code_id) : undefined;
        const standbyType = standbyByOp.get(op.id);
        const isLeaveOrRest = Boolean(area && (area.category === 'leave' || area.category === 'rest' || area.category === 'holiday'));
        const isOnDuty = Boolean(shift && !shift.is_off && !isLeaveOrRest);
        const opActs = dateActivities.filter(
          (a) => !a.is_sample && (a.lead_operator_id === op.id || (a.crew_operator_ids ?? []).includes(op.id)),
        );
        const pmsClosedToday = p.pmTasks.filter(
          (t) => t.status === 'done' && t.completed_at === p.date && resolvePmCreditedOperators(t).includes(op.id),
        ).length;
        return { op, shift, area, standbyType, isOnDuty, isLeaveOrRest, logsCount: opActs.length, pmsClosedToday, lastTimestamp: opActs[0]?.completed_at ?? opActs[0]?.created_at ?? null };
      })
      .filter((row) => row.isOnDuty || row.standbyType || row.logsCount > 0 || row.pmsClosedToday > 0)
      .sort((a, b) => Number(b.isOnDuty) - Number(a.isOnDuty) || b.logsCount - a.logsCount || a.op.full_name.localeCompare(b.op.full_name));
  }, [p.operators, dateAsgByOp, shiftBy, areaBy, standbyByOp, dateActivities, p.pmTasks, p.date]);

  const idleOnDutyCount = useMemo(
    () => dutyMatrix.filter((d) => d.isOnDuty && d.logsCount === 0 && d.pmsClosedToday === 0).length,
    [dutyMatrix],
  );

  const filteredActivities = useMemo(() => {
    return sortForReview(dateActivities).filter((a) => {
      if (filterAreaId && a.area_code_id !== filterAreaId) return false;
      if (filterType && currentMeterType(a.activity_type) !== currentMeterType(filterType)) return false;
      if (filterStatus === 'revised' ? !isRevisedLog(a) : filterStatus !== 'all' && a.status !== filterStatus) return false;
      if (filterOpId && a.lead_operator_id !== filterOpId && !(a.crew_operator_ids ?? []).includes(filterOpId)) return false;
      return true;
    });
  }, [dateActivities, filterAreaId, filterType, filterStatus, filterOpId]);

  const selectedActivity = useMemo(
    () => (selectedActivityId ? dateActivities.find((a) => a.id === selectedActivityId) ?? null : null),
    [dateActivities, selectedActivityId],
  );

  const scopedJobOrders = useMemo(
    () => (p.canVerifyActivity ? jobOrders : jobOrders.filter((j) => (j.assigned_operator_ids ?? []).length === 0 || (p.operatorId && (j.assigned_operator_ids ?? []).includes(p.operatorId)))),
    [jobOrders, p.canVerifyActivity, p.operatorId],
  );
  const joCounts = useMemo(() => ({
    open: scopedJobOrders.filter((j) => isOpenJobOrderStatus(j.status)).length,
    submitted: scopedJobOrders.filter((j) => j.status === 'submitted').length,
    completed: scopedJobOrders.filter((j) => j.status === 'completed' || j.status === 'cancelled').length,
    all: scopedJobOrders.length,
  }), [scopedJobOrders]);
  const filteredJobOrders = useMemo(() => {
    if (joFilter === 'open') return scopedJobOrders.filter((j) => isOpenJobOrderStatus(j.status));
    if (joFilter === 'submitted') return scopedJobOrders.filter((j) => j.status === 'submitted');
    return joFilter === 'completed' ? scopedJobOrders.filter((j) => j.status === 'completed' || j.status === 'cancelled') : scopedJobOrders;
  }, [scopedJobOrders, joFilter]);

  const pushVerifyUndoToast = useCallback((rows: DailyActivityRow[], label: string) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setVerifyUndoToast({
      label,
      prior: rows.map((r) => ({
        id: r.id, status: r.status, verified_by: r.verified_by ?? null,
        verified_at: r.verified_at ?? null, review_note: r.review_note ?? null,
        verified_signature_data: r.verified_signature_data ?? null,
      })),
    });
    undoTimerRef.current = setTimeout(() => setVerifyUndoToast(null), 7000);
  }, []);

  const updateActivityVerification = useCallback(
    async (act: DailyActivityRow, nextStatus: 'verified' | 'flagged', note?: string): Promise<boolean> => {
      if (!p.canVerifyActivity) return false;
      if (nextStatus === 'verified' && !canVerifyActivityRow(act, p.canVerifyActivity, p.userId, { isAdmin: p.isAdmin, operatorId: p.operatorId })) {
        showError('You cannot verify your own activity log.');
        return false;
      }
      const stampedSig = nextStatus === 'verified' ? (mySignature ?? null) : null;
      const basePatch = {
        status: nextStatus, verified_by: p.userId,
        verified_at: new Date().toISOString(), review_note: note?.trim() || null,
      };
      const { data: nextRow, error } = await updateActivityVerificationRow(sb, act.id, basePatch, stampedSig);
      if (error || !nextRow) {
        showError(`Could not update verification: ${error?.message ?? 'no row returned'}`);
        return false;
      }
      setActivities((prev) => prev.map((x) => (x.id === act.id ? nextRow : x)));
      setJobOrders((prev) => applyActivityReviewToJobOrders(prev, [nextRow]));
      setSelectedIds((prev) => prev.filter((id) => id !== act.id));
      setFlaggingId(null);
      setFlagReason('');
      if (nextStatus === 'verified') {
        const typeLabel = ACTIVITY_BY_ID[act.activity_type]?.shortLabel ?? act.activity_type;
        pushVerifyUndoToast([act], `${typeLabel} marked verified`);
      }
      return true;
    },
    [sb, p.canVerifyActivity, p.userId, p.isAdmin, p.operatorId, mySignature, pushVerifyUndoToast, showError],
  );

  const verifiableFiltered = useMemo(
    () => filteredActivities.filter((a) => canVerifyActivityRow(a, p.canVerifyActivity, p.userId, { isAdmin: p.isAdmin, operatorId: p.operatorId })),
    [filteredActivities, p.canVerifyActivity, p.userId, p.isAdmin, p.operatorId],
  );
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedVerifiableRows = useMemo(
    () => verifiableFiltered.filter((a) => selectedIdSet.has(a.id)),
    [verifiableFiltered, selectedIdSet],
  );

  const bulkVerifySelected = useCallback(async () => {
    if (!p.canVerifyActivity || selectedVerifiableRows.length === 0 || bulkVerifying) return;
    setBulkVerifying(true);
    try {
      const ids = selectedVerifiableRows.map((r) => r.id);
      const stampedSig = mySignature ?? null;
      const basePatch = {
        status: 'verified' as const, verified_by: p.userId,
        verified_at: new Date().toISOString(), review_note: null,
      };
      const { data: updatedRows, error } = await updateActivitiesVerification(sb, ids, basePatch, stampedSig);
      if (error) {
        showError(`Could not verify selected logs: ${error.message}`);
        return;
      }
      const updatedMap = new Map(updatedRows.map((r) => [r.id, r]));
      setActivities((prev) => prev.map((x) => updatedMap.get(x.id) ?? x));
      setJobOrders((prev) => applyActivityReviewToJobOrders(prev, updatedRows));
      setSelectedIds([]);
      pushVerifyUndoToast(
        selectedVerifiableRows,
        `${selectedVerifiableRows.length} log${selectedVerifiableRows.length === 1 ? '' : 's'} marked verified`,
      );
    } finally {
      setBulkVerifying(false);
    }
  }, [sb, p.canVerifyActivity, p.userId, mySignature, selectedVerifiableRows, bulkVerifying, pushVerifyUndoToast, showError]);

  const detailCanVerify = Boolean(selectedActivity && canVerifyActivityRow(selectedActivity, p.canVerifyActivity, p.userId, { isAdmin: p.isAdmin, operatorId: p.operatorId }));
  const detailCanFlag = Boolean(selectedActivity && p.canVerifyActivity && !selectedActivity.is_sample && selectedActivity.status !== 'flagged');

  const detailQueue = useDetailReviewQueue({
    selectedId: selectedActivityId,
    onSelectId: (id) => { setFlaggingId(null); setFlagReason(''); setSelectedActivityId(id); },
    canVerify: detailCanVerify,
    canFlag: detailCanFlag,
    disabled: Boolean(!selectedActivity || loggerOpen || pendingDeleteAct || printState),
    onSwipeVerify: () => {
      if (selectedActivity) void updateActivityVerification(selectedActivity, 'verified').then((ok) => { if (ok) detailQueue.advanceAfterAction(selectedActivity.id); });
    },
    onSwipeFlag: () => { if (selectedActivity) { setFlaggingId(selectedActivity.id); setFlagReason(''); } },
    onQueueComplete: (mode, n) => showSuccess(`Reviewed all ${n} ${mode === 'selected' ? 'selected' : 'unverified'} log${n === 1 ? '' : 's'}.`),
  });

  const openActivityDetail = useCallback(
    (actId: string) => detailQueue.openUnverifiedQueue(actId, p.canVerifyActivity ? verifiableFiltered.map((r) => r.id) : []),
    [p.canVerifyActivity, detailQueue, verifiableFiltered],
  );
  const openSelectedReviewQueue = useCallback(() => detailQueue.openSelectedQueue(selectedVerifiableRows.map((r) => r.id)), [detailQueue, selectedVerifiableRows]);
  const closeActivityDetail = useCallback(() => { detailQueue.clearQueue(); setFlaggingId(null); setFlagReason(''); setSelectedActivityId(null); }, [detailQueue]);

  const { getRowTouchHandlers } = useActivityRowGestures<DailyActivityRow>({
    onSwipeVerify: (act) => void updateActivityVerification(act, 'verified'),
    onLongPressSelect: (actId) => setSelectedIds((prev) => (prev.includes(actId) ? prev.filter((id) => id !== actId) : [...prev, actId])),
    onRowClick: (act, rowIdx) => { setFocusedRowIdx(rowIdx); openActivityDetail(act.id); },
  });

  const undoLastVerify = useCallback(async () => {
    if (!verifyUndoToast || !p.canVerifyActivity) return;
    const { prior } = verifyUndoToast;
    setVerifyUndoToast(null);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);

    const restored: DailyActivityRow[] = [];
    for (const snap of prior) {
      const priorSig = snap.verified_signature_data ?? null;
      const basePatch = {
        status: snap.status, verified_by: snap.verified_by,
        verified_at: snap.verified_at, review_note: snap.review_note,
      };
      const { data: restoredRow, error } = await updateActivityVerificationRow(sb, snap.id, basePatch, priorSig);
      if (error) {
        showError(`Could not undo verification: ${error.message}`);
        return;
      }
      if (restoredRow) restored.push(restoredRow);
    }
    const restoredMap = new Map(restored.map((r) => [r.id, r]));
    setActivities((prev) => prev.map((x) => restoredMap.get(x.id) ?? x));
    setJobOrders((prev) => applyActivityReviewToJobOrders(prev, restored));
  }, [sb, verifyUndoToast, p.canVerifyActivity, showError]);

  useEffect(() => {
    if (tab !== 'monitor' || activityView !== 'list') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (loggerOpen || pendingDeleteAct !== null || printState !== null) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const inEditableField = Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'));
      if (e.key === 'Escape') {
        if (inEditableField) return;
        if (selectedActivityId) { setSelectedActivityId(null); return; }
        if (selectedIds.length > 0) setSelectedIds([]);
        return;
      }
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"], [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="option"]')) return;

      const openActivity = selectedActivityId ? activities.find((a) => a.id === selectedActivityId) ?? null : null;
      if (openActivity) {
        if (e.key.toLowerCase() === 'v' && canVerifyActivityRow(openActivity, p.canVerifyActivity, p.userId, { isAdmin: p.isAdmin, operatorId: p.operatorId })) {
          e.preventDefault();
          void updateActivityVerification(openActivity, 'verified');
        }
        return;
      }

      if (filteredActivities.length === 0) return;
      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedRowIdx((idx) => Math.min(filteredActivities.length - 1, Math.max(0, idx + 1)));
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedRowIdx((idx) => Math.max(0, idx <= 0 ? 0 : idx - 1));
      } else if ((e.key === 'Enter' || e.key === 'o') && focusedRowIdx >= 0 && focusedRowIdx < filteredActivities.length) {
        e.preventDefault();
        setSelectedActivityId(filteredActivities[focusedRowIdx].id);
      } else if (e.key === 'x' && p.canVerifyActivity && focusedRowIdx >= 0 && focusedRowIdx < filteredActivities.length) {
        const row = filteredActivities[focusedRowIdx];
        if (canVerifyActivityRow(row, p.canVerifyActivity, p.userId, { isAdmin: p.isAdmin, operatorId: p.operatorId })) {
          e.preventDefault();
          setSelectedIds((prev) => (prev.includes(row.id) ? prev.filter((id) => id !== row.id) : [...prev, row.id]));
        }
      } else if (e.key.toLowerCase() === 'v' && p.canVerifyActivity && focusedRowIdx >= 0 && focusedRowIdx < filteredActivities.length) {
        const row = filteredActivities[focusedRowIdx];
        if (canVerifyActivityRow(row, p.canVerifyActivity, p.userId, { isAdmin: p.isAdmin, operatorId: p.operatorId })) {
          e.preventDefault();
          void updateActivityVerification(row, 'verified');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, activityView, loggerOpen, pendingDeleteAct, printState, selectedActivityId, activities, selectedIds.length, filteredActivities, focusedRowIdx, p.canVerifyActivity, p.userId, p.isAdmin, p.operatorId, updateActivityVerification]);

  async function togglePhotoHold(act: DailyActivityRow) {
    if (!p.canVerifyActivity || act.is_sample) return;
    const nextHold = !act.photo_hold;
    const { data, error } = await updateActivityPhotoHold(() => sb, act.id, nextHold, p.userId);
    if (error || !data) { showError(`Could not update photo hold: ${error ?? 'no row returned'}`); return; }
    setActivities((prev) => prev.map((x) => (x.id === act.id ? data : x)));
    showSuccess(nextHold ? 'Evidence hold placed on photos (protected up to 365 days).' : 'Evidence photo hold released.');
  }

  async function handleDeleteActivity(act: DailyActivityRow) {
    setDeletingAct(true);
    try {
      const { deleted, error } = await deleteDailyActivityRow(() => sb, act.id);
      if (error || !deleted) {
        showError(error && !error.startsWith('Could not delete') ? `Could not delete activity: ${error}` : (error ?? 'Could not delete activity: reviewed logs cannot be deleted.'));
        return;
      }
      setActivities((prev) => prev.filter((x) => x.id !== act.id));
      if (selectedActivityId === act.id) setSelectedActivityId(null);
      showSuccess('Activity deleted.');
    } finally {
      setDeletingAct(false);
      setPendingDeleteAct(null);
    }
  }

  const onDutyCount = dutyMatrix.filter((r) => r.isOnDuty).length;
  const verifiedCount = dateActivities.filter((a) => a.status === 'verified').length;
  const flaggedCount = dateActivities.filter((a) => a.status === 'flagged').length;
  const openJoCount = filteredJobOrders.filter((j) => !j.is_sample && isOpenJobOrderStatus(j.status)).length;
  const openHighJos = jobOrders.filter((j) => !j.is_sample && isOpenJobOrderStatus(j.status) && j.priority === 'high').length;
  const overduePms = p.pmTasks.filter((t) => t.status !== 'done' && t.scheduled_date < p.date).length;
  const visibleDutyRows = matrixExpanded ? dutyMatrix : dutyMatrix.slice(0, MATRIX_PREVIEW_COUNT);
  const hasActiveFilters = Boolean(filterAreaId || filterType || filterOpId || filterStatus !== 'all');
  const resetFilters = () => { setFilterAreaId(''); setFilterType(''); setFilterOpId(''); setFilterStatus('all'); };
  const openNewLogger = (leadOpId: string | null = p.operatorId) => { setLinkedJoForLog(null); setLoggerLeadOpId(leadOpId); setLoggerOpen(true); };
  const openEditLogger = (act: DailyActivityRow) => { setLinkedJoForLog(null); setEditingActivity(act); setLoggerOpen(true); };
  const { flaggedMine: myFlagged, revisedToReview } = useReviewQueue({
    enabled: tab === 'monitor', snapshot: p.reviewQueue ?? [], live: activities,
    userId: p.userId, operatorId: p.operatorId, isAdmin: p.isAdmin, canVerify: p.canVerifyActivity,
  });
  const revisedCount = dateActivities.filter(isRevisedLog).length;
  const firstFlaggedReviewer = useMemo(() => (myFlagged.length > 0 ? resolveActivityReviewer(myFlagged[0], profileById) : null), [myFlagged, profileById]);

  return {
    tab, handleTabChange, navigateDate, activities, setActivities, mySignature,
    paviaTodayDone, canLogPaviaReadings, jobOrders, setJobOrders, handovers, setHandovers,
    pmLocations, setPmLocations, routeBases, setRouteBases,
    filterAreaId, setFilterAreaId, filterType, setFilterType, filterOpId, setFilterOpId,
    filterStatus, setFilterStatus, activityView, setActivityView,
    selectedActivityId, setSelectedActivityId, selectedActivity, matrixExpanded, setMatrixExpanded,
    loggerOpen, setLoggerOpen, loggerLeadOpId, setLoggerLeadOpId, linkedJoForLog, setLinkedJoForLog,
    editingActivity, setEditingActivity, printState, setPrintState,
    flaggingId, setFlaggingId, flagReason, setFlagReason,
    pendingDeleteAct, setPendingDeleteAct, deletingAct,
    paviaReminderDismissed, setPaviaReminderDismissed, banner, setBanner, handleExternalBannerMsg,
    selectedIds, setSelectedIds, focusedRowIdx, bulkVerifying, verifyUndoToast, setVerifyUndoToast,
    joFilter, setJoFilter, joCounts, canLogHandover,
    opBy, profileById, areaBy, stationAreas, dateAssignments, dateActivities, dutyMatrix,
    visibleDutyRows, idleOnDutyCount, filteredActivities, filteredJobOrders,
    verifiableFiltered, selectedIdSet, selectedVerifiableRows,
    onDutyCount, verifiedCount, flaggedCount, revisedCount, openJoCount, openHighJos, overduePms,
    hasActiveFilters, resetFilters, openNewLogger, openEditLogger,
    myFlagged, revisedToReview, firstFlaggedReviewer,
    updateActivityVerification, bulkVerifySelected, undoLastVerify, togglePhotoHold, handleDeleteActivity,
    getRowTouchHandlers, detailQueue, detailCanVerify, detailCanFlag,
    openActivityDetail, openSelectedReviewQueue, closeActivityDetail,
  };
}
