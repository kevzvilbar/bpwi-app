'use client';

import FacilityStatusPanel from '@/components/FacilityStatusPanel';
import type { FacilityStatus } from '@/lib/facility-outage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { subscribeVisibilityAwareChannel } from '@/lib/supabase/realtime';
import { DAILY_ACTIVITY_LIST_COLUMNS } from '@/lib/query-columns';
import { addIsoDays as addDays, fmtTimeManila, formatShortDayDate } from '@/lib/date';
import { isValidCoordinate } from '@/lib/route-footprints';
import { resolvePmCreditedOperators } from '@/lib/pm-credit';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';
import type { RouteBaseRow } from '@/lib/route-bases';
import { ACTIVITY_BY_ID, ACTIVITY_TYPES, canDeleteActivity, canEditActivity, type DailyActivityRow, type JobOrderRow, type ShiftHandoverRow } from '@/lib/activity-types';
import { NAV_TAB_SYNC_EVENT, type ActivitiesTabId } from '@/lib/navigation';
import { resolveActivityReviewer, type ActivityProfileLookup } from '@/lib/activity-report-parameters';
import type { LinkedJobOrder } from '@/components/ActivityLoggerModal';
import ActivityFeedCard, { type PrintPreviewMode } from '@/components/ActivityFeedCard';
import { ActivityDetailFooter, ActivityDetailPanel } from '@/components/activities/ActivityDetailPanel';
import DutyMatrixSection from '@/components/activities/DutyMatrixSection';
import { useActivityRowGestures } from '@/components/activities/useActivityRowGestures';
import { AlertBanner, Badge, DatePickerButton, EmptyState, PageHeader, SegmentedTabs, SlideOver, Sparkline } from '@/components/ui';
import type { SparklinePoint } from '@/lib/sparklines';
import ConfirmDialog from '@/components/ConfirmDialog';
import SampleCleanupHealth from '@/components/SampleCleanupHealth';
import SetupHealthBanner from '@/components/SetupHealthBanner';
import { enqueueOfflineActivity } from '@/lib/offline-queue';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import {
  updateActivitiesVerification,
  updateActivityVerification as updateActivityVerificationRow,
} from '@/lib/activity-verification-api';

const ActivityLoggerModal = dynamic(() => import('@/components/ActivityLoggerModal'), { ssr: false });
const PrintableActivityReport = dynamic(() => import('@/components/PrintableActivityReport'), { ssr: false });
const ActivitiesKpiTab = dynamic(() => import('@/components/ActivitiesKpiTab'), { ssr: false });
const ActivitiesPaviaPlantTab = dynamic(() => import('@/components/ActivitiesPaviaPlantTab'), { ssr: false });
const ActivitiesWaterLossTab = dynamic(() => import('@/components/ActivitiesWaterLossTab'), { ssr: false });
const ActivitiesRoutesTab = dynamic(() => import('@/components/ActivitiesRoutesTab'), { ssr: false });
const JobOrdersTab = dynamic(() => import('@/components/JobOrdersTab'), { ssr: false });
const ShiftHandoversTab = dynamic(() => import('@/components/ShiftHandoversTab'), { ssr: false });

type MonOp = { id: string; full_name: string; position: string | null; phone_number: string | null; default_station: string | null };
type MonShift = { id: string; code: string; description: string | null; duration_hours: number; start_time: string | null; end_time: string | null; background_color: string; text_color: string; is_off: boolean };
type MonArea = { id: string; code: string; name: string | null; category: string; background_color: string; text_color: string; sub_sites?: string[] };
type MonAsg = { operator_id: string; schedule_date: string; shift_type_id: string | null; area_code_id: string | null };
type MonStandby = { operator_id: string; standby_type: string };
type MonPm = { id: string; activity_type: string; title: string; scheduled_date: string; completed_at: string | null; status: string; assigned_operator_ids: string[]; completed_by_operator_ids?: string[] | null };

function applyRealtimeRecord<T extends { id: string }>(
  setList: React.Dispatch<React.SetStateAction<T[]>>,
  payload: { eventType: string; old: Record<string, unknown>; new: Record<string, unknown> },
  acceptNew?: (rec: T) => boolean,
) {
  const rec = (payload.eventType === 'DELETE' ? payload.old : payload.new) as unknown as T;
  if (!rec?.id) return;
  if (payload.eventType === 'DELETE') {
    setList((prev) => prev.filter((x) => x.id !== rec.id));
    return;
  }
  if (acceptNew && !acceptNew(rec)) return;
  setList((prev) => (prev.some((x) => x.id === rec.id) ? prev.map((x) => (x.id === rec.id ? rec : x)) : [rec, ...prev]));
}

export default function ActivitiesMonitor(p: {
  date: string;
  today: string;
  initialTab?: ActivitiesTabId;
  initialOpId?: string;
  orgId: string;
  orgName: string;
  userId: string;
  role: string;
  operatorId: string | null;
  userSignatureData?: string | null;
  canLogActivity: boolean;
  canLogSampleActivity?: boolean;
  canVerifyActivity: boolean;
  isAdmin: boolean;
  operators: MonOp[];
  profiles?: ActivityProfileLookup[];
  shifts: MonShift[];
  areas: MonArea[];
  assignments: MonAsg[];
  standby: MonStandby[];
  pmTasks: MonPm[];
  activities: DailyActivityRow[];
  jobOrders: JobOrderRow[];
  handovers: ShiftHandoverRow[];
  pmLocations?: PmLocationRow[];
  gensets?: GensetRow[];
  routeBases?: RouteBaseRow[];
  routeBasesTableReady?: boolean;
  canManagePmLocations?: boolean;
  paviaTodayReadingLogged?: boolean;
  facilityStatuses?: FacilityStatus[];
  trends?: {
    activitiesDaily?: SparklinePoint[];
    plantDistDaily?: SparklinePoint[];
    waterLossDaily?: SparklinePoint[];
  };
  schemaWarning: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<ActivitiesTabId>(p.initialTab ?? 'monitor');
  const [activities, setActivities] = useState<DailyActivityRow[]>(p.activities);
  const [mySignature, setMySignature] = useState<string | null>(p.userSignatureData ?? null);
  const [paviaTodayDone, setPaviaTodayDone] = useState<boolean>(p.paviaTodayReadingLogged ?? true);

  useEffect(() => {
    setMySignature(p.userSignatureData ?? null);
  }, [p.userSignatureData]);

  useEffect(() => {
    const onSigUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ signatureData?: string | null }>).detail;
      setMySignature(detail?.signatureData ?? null);
    };
    window.addEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
    return () => window.removeEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
  }, []);

  useEffect(() => {
    setPaviaTodayDone(p.paviaTodayReadingLogged ?? true);
  }, [p.paviaTodayReadingLogged]);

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

  useEffect(() => {
    setPmLocations(p.pmLocations ?? []);
  }, [p.pmLocations]);

  useEffect(() => {
    setRouteBases(p.routeBases ?? []);
  }, [p.routeBases]);

  const [filterAreaId, setFilterAreaId] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterOpId, setFilterOpId] = useState(p.initialOpId ?? '');
  const [filterStatus, setFilterStatus] = useState<'all' | 'submitted' | 'verified' | 'flagged'>('all');
  const [activityView, setActivityView] = useState<'list' | 'cards'>('list');
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [matrixExpanded, setMatrixExpanded] = useState(false);

  const [loggerOpen, setLoggerOpen] = useState(false);
  const [loggerLeadOpId, setLoggerLeadOpId] = useState<string | null>(null);
  const [linkedJoForLog, setLinkedJoForLog] = useState<LinkedJobOrder | null>(null);
  const [editingActivity, setEditingActivity] = useState<DailyActivityRow | null>(null);

  const [printState, setPrintState] = useState<{ mode: PrintPreviewMode; activity?: DailyActivityRow | null; jobOrder?: JobOrderRow | null } | null>(null);
  const [flaggingId, setFlaggingId] = useState<string | null>(null);
  const [flagReason, setFlagReason] = useState('');
  const [pendingDeleteAct, setPendingDeleteAct] = useState<DailyActivityRow | null>(null);
  const [deletingAct, setDeletingAct] = useState(false);
  const [paviaReminderDismissed, setPaviaReminderDismissed] = useState(false);
  const [openPaviaLogOnMount, setOpenPaviaLogOnMount] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusedRowIdx, setFocusedRowIdx] = useState<number>(-1);
  const [bulkVerifying, setBulkVerifying] = useState(false);
  const [verifyUndoToast, setVerifyUndoToast] = useState<{
    label: string;
    prior: Array<{
      id: string;
      status: DailyActivityRow['status'];
      verified_by: string | null;
      verified_at: string | null;
      review_note: string | null;
      verified_signature_data?: string | null;
    }>;
  } | null>(null);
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

  const canManageJo = Boolean(p.isAdmin || p.canLogSampleActivity);
  const [joFilter, setJoFilter] = useState<'open' | 'completed' | 'all'>('open');
  const canLogHandover = Boolean(p.canLogActivity || p.canLogSampleActivity);

  useEffect(() => setActivities(p.activities), [p.activities]);
  useEffect(() => setJobOrders(p.jobOrders), [p.jobOrders]);
  useEffect(() => setHandovers(p.handovers), [p.handovers]);

  useEffect(() => {
    return subscribeVisibilityAwareChannel({
      sb: supabaseBrowser(),
      channelName: 'bpwi-activities-hub',
      onReconnect: () => router.refresh(),
      listeners: [
        { table: 'daily_activities', onEvent: (pl) => applyRealtimeRecord(setActivities, pl, (rec) => rec.activity_date === p.date) },
        { table: 'job_orders', onEvent: (pl) => applyRealtimeRecord(setJobOrders, pl) },
        { table: 'shift_handovers', onEvent: (pl) => applyRealtimeRecord(setHandovers, pl) },
      ],
    });
  }, [p.date, router]);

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
    return dateActivities.filter((a) => {
      if (filterAreaId && a.area_code_id !== filterAreaId) return false;
      if (filterType && a.activity_type !== filterType) return false;
      if (filterStatus !== 'all' && a.status !== filterStatus) return false;
      if (filterOpId && a.lead_operator_id !== filterOpId && !(a.crew_operator_ids ?? []).includes(filterOpId)) return false;
      return true;
    });
  }, [dateActivities, filterAreaId, filterType, filterStatus, filterOpId]);

  const selectedActivity = useMemo(
    () => (selectedActivityId ? dateActivities.find((a) => a.id === selectedActivityId) ?? null : null),
    [dateActivities, selectedActivityId],
  );

  const filteredJobOrders = useMemo(() => {
    const scoped = p.canVerifyActivity
      ? jobOrders
      : jobOrders.filter(
          (j) => (j.assigned_operator_ids ?? []).length === 0 || (p.operatorId && (j.assigned_operator_ids ?? []).includes(p.operatorId)),
        );
    if (joFilter === 'open') return scoped.filter((j) => j.status === 'pending' || j.status === 'in_progress');
    if (joFilter === 'completed') return scoped.filter((j) => j.status === 'completed' || j.status === 'cancelled');
    return scoped;
  }, [jobOrders, joFilter, p.canVerifyActivity, p.operatorId]);

  const pushVerifyUndoToast = useCallback(
    (
      rows: DailyActivityRow[],
      label: string,
    ) => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setVerifyUndoToast({
        label,
        prior: rows.map((r) => ({
          id: r.id,
          status: r.status,
          verified_by: r.verified_by ?? null,
          verified_at: r.verified_at ?? null,
          review_note: r.review_note ?? null,
          verified_signature_data: r.verified_signature_data ?? null,
        })),
      });
      undoTimerRef.current = setTimeout(() => setVerifyUndoToast(null), 7000);
    },
    [],
  );

  const updateActivityVerification = useCallback(
    async (act: DailyActivityRow, nextStatus: 'verified' | 'flagged', note?: string) => {
      if (!p.canVerifyActivity) return;
      const stampedSig = nextStatus === 'verified' ? (mySignature ?? null) : null;
      const basePatch = {
        status: nextStatus,
        verified_by: p.userId,
        verified_at: new Date().toISOString(),
        review_note: note?.trim() || null,
      };
      const { data: nextRow, error } = await updateActivityVerificationRow(supabaseBrowser(), act.id, basePatch, stampedSig);
      if (error || !nextRow) {
        showError(`Could not update verification: ${error?.message ?? 'no row returned'}`);
        return;
      }
      setActivities((prev) => prev.map((x) => (x.id === act.id ? nextRow : x)));
      setSelectedIds((prev) => prev.filter((id) => id !== act.id));
      setFlaggingId(null);
      setFlagReason('');
      if (nextStatus === 'verified') {
        const typeLabel = ACTIVITY_BY_ID[act.activity_type]?.shortLabel ?? act.activity_type;
        pushVerifyUndoToast([act], `${typeLabel} marked verified`);
      }
    },
    [p.canVerifyActivity, p.userId, mySignature, pushVerifyUndoToast, showError],
  );

  const verifiableFiltered = useMemo(
    () => filteredActivities.filter((a) => p.canVerifyActivity && !a.is_sample && a.status !== 'verified'),
    [filteredActivities, p.canVerifyActivity],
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
        status: 'verified' as const,
        verified_by: p.userId,
        verified_at: new Date().toISOString(),
        review_note: null,
      };
      const { data: updatedRows, error } = await updateActivitiesVerification(supabaseBrowser(), ids, basePatch, stampedSig);
      if (error) {
        showError(`Could not verify selected logs: ${error.message}`);
        return;
      }
      const updatedMap = new Map(updatedRows.map((r) => [r.id, r]));
      setActivities((prev) => prev.map((x) => updatedMap.get(x.id) ?? x));
      setSelectedIds([]);
      pushVerifyUndoToast(
        selectedVerifiableRows,
        `${selectedVerifiableRows.length} log${selectedVerifiableRows.length === 1 ? '' : 's'} marked verified`,
      );
    } finally {
      setBulkVerifying(false);
    }
  }, [p.canVerifyActivity, p.userId, mySignature, selectedVerifiableRows, bulkVerifying, pushVerifyUndoToast, showError]);

  const { getRowTouchHandlers } = useActivityRowGestures<DailyActivityRow>({
    onSwipeVerify: (act) => void updateActivityVerification(act, 'verified'),
    onLongPressSelect: (actId) =>
      setSelectedIds((prev) => (prev.includes(actId) ? prev.filter((id) => id !== actId) : [...prev, actId])),
    onRowClick: (act, rowIdx) => {
      setFocusedRowIdx(rowIdx);
      setSelectedActivityId(act.id);
    },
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
        status: snap.status,
        verified_by: snap.verified_by,
        verified_at: snap.verified_at,
        review_note: snap.review_note,
      };
      const { data: restoredRow, error } = await updateActivityVerificationRow(supabaseBrowser(), snap.id, basePatch, priorSig);
      if (error) {
        showError(`Could not undo verification: ${error.message}`);
        return;
      }
      if (restoredRow) restored.push(restoredRow);
    }
    const restoredMap = new Map(restored.map((r) => [r.id, r]));
    setActivities((prev) => prev.map((x) => restoredMap.get(x.id) ?? x));
  }, [verifyUndoToast, p.canVerifyActivity, showError]);

  useEffect(() => {
    if (tab !== 'monitor' || activityView !== 'list') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (loggerOpen || pendingDeleteAct !== null || printState !== null) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const inEditableField = Boolean(
        target?.closest('input, textarea, select, [contenteditable="true"]'),
      );
      if (e.key === 'Escape') {
        if (inEditableField) return;
        if (selectedActivityId) {
          setSelectedActivityId(null);
          return;
        }
        if (selectedIds.length > 0) {
          setSelectedIds([]);
        }
        return;
      }
      if (
        target?.closest(
          'input, textarea, select, button, a, [contenteditable="true"], [role="button"], [role="link"], [role="menuitem"], [role="tab"], [role="checkbox"], [role="option"]',
        )
      ) {
        return;
      }

      const openActivity = selectedActivityId
        ? activities.find((a) => a.id === selectedActivityId) ?? null
        : null;
      if (openActivity) {
        if (
          e.key.toLowerCase() === 'v' &&
          p.canVerifyActivity &&
          !openActivity.is_sample &&
          openActivity.status !== 'verified'
        ) {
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
        if (!row.is_sample && row.status !== 'verified') {
          e.preventDefault();
          setSelectedIds((prev) => (prev.includes(row.id) ? prev.filter((id) => id !== row.id) : [...prev, row.id]));
        }
      } else if (e.key.toLowerCase() === 'v' && p.canVerifyActivity && focusedRowIdx >= 0 && focusedRowIdx < filteredActivities.length) {
        const row = filteredActivities[focusedRowIdx];
        if (!row.is_sample && row.status !== 'verified') {
          e.preventDefault();
          void updateActivityVerification(row, 'verified');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    tab,
    activityView,
    loggerOpen,
    pendingDeleteAct,
    printState,
    selectedActivityId,
    activities,
    selectedIds.length,
    filteredActivities,
    focusedRowIdx,
    p.canVerifyActivity,
    updateActivityVerification,
  ]);

  async function togglePhotoHold(act: DailyActivityRow) {
    if (!p.canVerifyActivity || act.is_sample) return;
    const nextHold = !act.photo_hold;
    const { data, error } = await supabaseBrowser()
      .from('daily_activities')
      .update({
        photo_hold: nextHold,
        photo_hold_by: nextHold ? p.userId : null,
        photo_hold_at: nextHold ? new Date().toISOString() : null,
      })
      .eq('id', act.id)
      .select(DAILY_ACTIVITY_LIST_COLUMNS)
      .single();
    if (error) {
      showError(`Could not update photo hold: ${error.message}`);
      return;
    }
    setActivities((prev) => prev.map((x) => (x.id === act.id ? (data as unknown as DailyActivityRow) : x)));
    showSuccess(nextHold ? 'Evidence hold placed on photos (protected up to 365 days).' : 'Evidence photo hold released.');
  }

  async function handleDeleteActivity(act: DailyActivityRow) {
    setDeletingAct(true);
    try {
      const { data, error } = await supabaseBrowser()
        .from('daily_activities')
        .delete()
        .eq('id', act.id)
        .select('id');
      if (error) {
        showError(`Could not delete activity: ${error.message}`);
        return;
      }
      if (!data || data.length === 0) {
        showError('Could not delete activity: reviewed logs cannot be deleted.');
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
  const openJoCount = filteredJobOrders.filter((j) => !j.is_sample && (j.status === 'pending' || j.status === 'in_progress')).length;
  const openHighJos = jobOrders.filter((j) => !j.is_sample && (j.status === 'pending' || j.status === 'in_progress') && j.priority === 'high').length;
  const overduePms = p.pmTasks.filter((t) => t.status !== 'done' && t.scheduled_date < p.date).length;
  const MATRIX_PREVIEW_COUNT = 4;
  const visibleDutyRows = matrixExpanded ? dutyMatrix : dutyMatrix.slice(0, MATRIX_PREVIEW_COUNT);
  const hasActiveFilters = Boolean(filterAreaId || filterType || filterOpId || filterStatus !== 'all');
  const resetFilters = () => {
    setFilterAreaId('');
    setFilterType('');
    setFilterOpId('');
    setFilterStatus('all');
  };
  const openNewLogger = (leadOpId: string | null = p.operatorId) => {
    setLinkedJoForLog(null);
    setLoggerLeadOpId(leadOpId);
    setLoggerOpen(true);
  };
  const renderFeedCard = (act: DailyActivityRow) => (
    <ActivityFeedCard
      key={act.id}
      act={act}
      area={act.area_code_id ? areaBy.get(act.area_code_id) : undefined}
      leadName={act.lead_operator_id ? opBy.get(act.lead_operator_id)?.full_name : undefined}
      crewNames={(act.crew_operator_ids ?? []).map((id) => opBy.get(id)?.full_name).filter(Boolean) as string[]}
      reviewer={resolveActivityReviewer(act, profileById)}
      canVerifyActivity={p.canVerifyActivity}
      canEdit={canEditActivity(act, p.userId, p.isAdmin)}
      canDelete={canDeleteActivity(act, p.userId, p.isAdmin)}
      isFlagging={flaggingId === act.id}
      flagReason={flagReason}
      onFlagReasonChange={setFlagReason}
      onToggleFlag={() => { setFlaggingId(flaggingId === act.id ? null : act.id); setFlagReason(''); }}
      onVerify={() => void updateActivityVerification(act, 'verified')}
      onConfirmFlag={() => void updateActivityVerification(act, 'flagged', flagReason)}
      onTogglePhotoHold={() => void togglePhotoHold(act)}
      onPrint={(mode) => setPrintState({ mode, activity: act })}
      onEdit={() => { setLinkedJoForLog(null); setEditingActivity(act); setLoggerOpen(true); }}
      onDelete={() => setPendingDeleteAct(act)}
    />
  );

  return (
    <div className="stack-md activities-monitor-shell" style={{ maxWidth: 1440, margin: '0 auto', padding: '12px 16px 40px' }}>
      <div className="stack-xs mobile-toolbar-compact activities-monitor-header">
        <PageHeader
          className="mb-0"
          title={p.canVerifyActivity ? 'Operations Monitor' : 'My Activities'}
          subtitle={
            p.canVerifyActivity
              ? 'Live duty feed, routes, job orders, shift handovers, KPIs & water loss'
              : 'Your field logs, routes, job orders & shift handovers'
          }
          actions={
            <div className="activities-header-controls">
              <div className="row-xs" style={{ gap: 4, flexWrap: 'nowrap' }}>
                <button type="button" className="btn btn-sm" onClick={() => navigateDate(addDays(p.date, -1))} aria-label="Previous day">‹</button>
                <DatePickerButton value={p.date} today={p.today} onChange={navigateDate} ariaLabel="Monitoring date" />
                <button type="button" className="btn btn-sm" onClick={() => navigateDate(addDays(p.date, 1))} aria-label="Next day">›</button>
                {p.date !== p.today && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => navigateDate(p.today)}>Today</button>
                )}
              </div>
              {(p.canLogActivity || p.canLogSampleActivity) && (
                <button type="button" className="btn btn-primary btn-sm font-bold activities-log-btn" onClick={() => openNewLogger()}>
                  {p.canLogActivity ? (
                    <>+ Log<span className="desktop-only"> Activity</span></>
                  ) : (
                    <>+ Log<span className="desktop-only"> Sample</span></>
                  )}
                </button>
              )}
            </div>
          }
        />
      </div>

      {p.isAdmin && tab === 'monitor' && <SetupHealthBanner />}
      {p.isAdmin && <SampleCleanupHealth />}
      {p.schemaWarning && <AlertBanner tone="warn"><b>Setup Notice:</b> {p.schemaWarning}</AlertBanner>}
      {!paviaTodayDone && !paviaReminderDismissed && tab !== 'pavia-plant' && (p.canLogActivity || p.canVerifyActivity) && (
        <AlertBanner tone="warn" className="pavia-due-banner" onDismiss={() => setPaviaReminderDismissed(true)}>
          <div className="row-between-wrap pavia-due-banner-row" style={{ gap: 8 }}>
            <span className="pavia-due-text">
              <strong className="desktop-only">Pavia Plant Meter Reading Due ({formatShortDayDate(p.today)}): </strong>
              <strong className="mobile-inline-only">Pavia meter due ({formatShortDayDate(p.today)}) </strong>
              <span className="desktop-only">Not logged today yet.</span>
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setOpenPaviaLogOnMount(true);
                handleTabChange('pavia-plant');
              }}
            >
              Log<span className="desktop-only"> meters</span>
            </button>
          </div>
        </AlertBanner>
      )}
      <FacilityStatusPanel statuses={p.facilityStatuses ?? []} />
      {banner && <AlertBanner tone={banner.tone} onDismiss={() => setBanner(null)}>{banner.text}</AlertBanner>}

      <section
        aria-label="Today operations summary"
        className={`today-summary-band${!p.canVerifyActivity ? ' cols-3' : ''}`}
      >
        {p.canVerifyActivity && (
          <div className="today-summary-cell">
            <span className="today-summary-label">Crew on Duty</span>
            <span className="today-summary-value">{onDutyCount}</span>
            <span className={`today-summary-sub ${idleOnDutyCount > 0 ? 'tone-warn' : 'tone-ok'}`}>
              {idleOnDutyCount > 0 ? `${idleOnDutyCount} without logs yet` : 'All on-duty crew active'}
            </span>
          </div>
        )}
        <div className="today-summary-cell">
          <span className="today-summary-label">Logged Activities</span>
          <span className="today-summary-value">{dateActivities.length}</span>
          <span className="today-summary-sub">
            {verifiedCount} verified · {flaggedCount} flagged
          </span>
          {p.trends?.activitiesDaily && (
            <Sparkline points={p.trends.activitiesDaily} label="14-day activity log trend" tone="accent" width={96} height={22} />
          )}
        </div>
        <div className="today-summary-cell">
          <span className="today-summary-label">Open Job Orders</span>
          <span className="today-summary-value">{openJoCount}</span>
          <span className={`today-summary-sub ${openHighJos > 0 ? 'tone-danger' : 'tone-ok'}`}>
            {openHighJos > 0 ? `${openHighJos} high priority` : 'No high priority'}
          </span>
          {p.trends?.waterLossDaily && (
            <Sparkline points={p.trends.waterLossDaily} label="14-day water loss trend" unit="m³" tone="danger" width={96} height={22} />
          )}
        </div>
        <div className="today-summary-cell">
          <span className="today-summary-label">Plant Meter</span>
          {/* Calm status only: the "due" alarm lives in the banner above, so it is not repeated here. */}
          <span className="today-summary-value">{paviaTodayDone ? 'Logged' : 'Not yet'}</span>
          <span className={`today-summary-sub ${paviaTodayDone ? 'tone-ok' : ''}`}>
            {formatShortDayDate(p.date)}
          </span>
          {p.trends?.plantDistDaily && (
            <Sparkline points={p.trends.plantDistDaily} label="14-day Pavia distribution trend" unit="m³" tone="ok" width={96} height={22} />
          )}
        </div>
      </section>

      <div className="mobile-scroll-tabs">
        <SegmentedTabs
          ariaLabel="Activity monitoring sections"
          value={tab}
          onChange={handleTabChange}
          items={[
            { id: 'monitor', label: `${p.canVerifyActivity ? 'Duty Feed' : 'My Logs'} (${dateActivities.length})` },
            { id: 'routes', label: `Routes (${dateActivities.filter((a) => isValidCoordinate(a.gps_lat, a.gps_lng)).length})` },
            { id: 'job-orders', label: `Job Orders (${openJoCount} open)` },
            { id: 'handovers', label: `Handovers (${handovers.filter((h) => !h.is_sample && h.handover_date === p.date).length})` },
            { id: 'pavia-plant', label: 'Pavia Plant' },
            ...(p.canVerifyActivity
              ? [
                  { id: 'kpis' as const, label: 'KPIs & Fuel' },
                  { id: 'water-loss' as const, label: 'Water Loss' },
                ]
              : []),
          ]}
        />
      </div>

      {tab === 'monitor' && (
        <div className="stack-md">
          {!p.canLogActivity && (
            <div className="card card-pad-xs text-secondary-sm">
              Real activity submission is restricted to <b>operator</b> and <b>admin</b> logins.
              {p.canLogSampleActivity ? ' As department head, you can log 24h auto-expiring sample activities via + Log Sample.' : ` Your role (${p.role}) has monitoring${p.canVerifyActivity ? ' & verification' : ''} access.`}
            </div>
          )}

          {(() => {
            const myFlagged = dateActivities.filter(
              (a) => a.status === 'flagged' && canEditActivity(a, p.userId, p.isAdmin),
            );
            if (myFlagged.length === 0) return null;
            const first = myFlagged[0];
            const firstLabel = ACTIVITY_BY_ID[first.activity_type]?.label ?? first.activity_type;
            const firstReviewer = resolveActivityReviewer(first, profileById);
            return (
              <AlertBanner
                tone="danger"
                action={
                  myFlagged.length === 1 ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setLinkedJoForLog(null);
                        setEditingActivity(first);
                        setLoggerOpen(true);
                      }}
                    >
                      Fix &amp; Resubmit
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => setFilterStatus('flagged')}
                    >
                      Show Flagged ({myFlagged.length})
                    </button>
                  )
                }
              >
                {myFlagged.length === 1 ? (
                  <span>
                    <b>
                      Flagged log{firstReviewer ? ` (${firstReviewer.name})` : ''}:
                    </b>{' '}
                    {firstLabel}
                    {first.site_or_well ? ` — ${first.site_or_well}` : ''}
                    {first.review_note ? ` · "${first.review_note}"` : ' — needs correction.'}
                  </span>
                ) : (
                  <span>
                    <b>{myFlagged.length} flagged logs need correction.</b>
                    {first.review_note ? ` Latest note: "${first.review_note}"` : ''}
                  </span>
                )}
              </AlertBanner>
            );
          })()}

          {p.canVerifyActivity && (
            <DutyMatrixSection
              date={p.date}
              dutyMatrix={dutyMatrix}
              visibleDutyRows={visibleDutyRows}
              idleOnDutyCount={idleOnDutyCount}
              matrixPreviewCount={MATRIX_PREVIEW_COUNT}
              matrixExpanded={matrixExpanded}
              filterOpId={filterOpId}
              isAdmin={p.isAdmin}
              canLogActivity={p.canLogActivity}
              currentOperatorId={p.operatorId}
              onToggleFilterOp={setFilterOpId}
              onOpenNewLogger={openNewLogger}
              onToggleExpanded={() => setMatrixExpanded((prev) => !prev)}
            />
          )}

          <div className="card card-pad-sm activity-filter-bar mobile-toolbar-compact" role="region" aria-label="Filter activity logs">
            <div className="activity-status-chips" role="group" aria-label="Filter by status">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'submitted', label: 'Submitted' },
                  { id: 'verified', label: 'Verified' },
                  { id: 'flagged', label: 'Flagged' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`filter-chip${filterStatus === st.id ? ' is-active' : ''}`}
                  aria-pressed={filterStatus === st.id}
                  onClick={() => setFilterStatus(st.id)}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="activity-select-chips">
              <div className={`filter-chip-select${filterAreaId ? ' is-active' : ''}`}>
                <select
                  aria-label="Filter by station or area"
                  value={filterAreaId}
                  onChange={(e) => setFilterAreaId(e.target.value)}
                >
                  <option value="">Site: All</option>
                  {stationAreas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code}{a.name ? ` · ${a.name}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className={`filter-chip-select${filterType ? ' is-active' : ''}`}>
                <select
                  aria-label="Filter by activity type"
                  value={filterType}
                  onChange={(e) => setFilterType(e.target.value)}
                >
                  <option value="">Type: All</option>
                  {ACTIVITY_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.shortLabel ?? t.label}
                    </option>
                  ))}
                </select>
              </div>

              {p.canVerifyActivity && (
                <div className={`filter-chip-select${filterOpId ? ' is-active' : ''}`}>
                  <select
                    aria-label="Filter by operator"
                    value={filterOpId}
                    onChange={(e) => setFilterOpId(e.target.value)}
                  >
                    <option value="">Crew: All</option>
                    {p.operators.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.full_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {hasActiveFilters && (
                <button type="button" className="filter-chip is-reset" onClick={resetFilters}>
                  Reset
                </button>
              )}
            </div>

            <div className="row-xs" role="group" aria-label="Activity feed layout" style={{ marginLeft: 'auto' }}>
              <button
                type="button"
                className={`btn btn-xs${activityView === 'list' ? ' btn-primary' : ''}`}
                aria-pressed={activityView === 'list'}
                onClick={() => setActivityView('list')}
              >
                List
              </button>
              <button
                type="button"
                className={`btn btn-xs${activityView === 'cards' ? ' btn-primary' : ''}`}
                aria-pressed={activityView === 'cards'}
                onClick={() => setActivityView('cards')}
              >
                Cards
              </button>
            </div>
          </div>

          {filteredActivities.length === 0 ? (
            <EmptyState
              compact
              title={
                hasActiveFilters
                  ? `No activities for ${formatShortDayDate(p.date)} match the active filters.`
                  : `No field activities for ${formatShortDayDate(p.date)}.`
              }
              action={
                hasActiveFilters ? (
                  <button type="button" className="btn-link" onClick={resetFilters}>
                    Reset filters
                  </button>
                ) : undefined
              }
            />
          ) : activityView === 'list' ? (
            <div className="stack-xs">
              {selectedVerifiableRows.length > 0 && (
                <div className="activity-bulk-bar" role="region" aria-label="Bulk verification actions">
                  <span className="text-sm font-bold tabular-nums">
                    {selectedVerifiableRows.length} selected for verification
                  </span>
                  <div className="row-xs">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={bulkVerifying}
                      onClick={() => setSelectedIds([])}
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={bulkVerifying}
                      onClick={() => void bulkVerifySelected()}
                    >
                      {bulkVerifying ? 'Verifying…' : `Verify Selected (${selectedVerifiableRows.length})`}
                    </button>
                  </div>
                </div>
              )}

              <div className="card activity-list">
                <div className={`activity-list-header${p.canVerifyActivity ? ' has-select' : ''}`}>
                  {p.canVerifyActivity && (
                    <input
                      type="checkbox"
                      aria-label="Select all verifiable logs"
                      checked={verifiableFiltered.length > 0 && selectedVerifiableRows.length === verifiableFiltered.length}
                      disabled={verifiableFiltered.length === 0}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? verifiableFiltered.map((a) => a.id) : [])
                      }
                    />
                  )}
                  <span>Time</span>
                  <span>Activity</span>
                  <span>Site</span>
                  <span>Lead</span>
                  <span>Status</span>
                  <span style={{ textAlign: 'right' }}>Actions</span>
                </div>
                {filteredActivities.map((act, rowIdx) => {
                  const def = ACTIVITY_BY_ID[act.activity_type];
                  const area = act.area_code_id ? areaBy.get(act.area_code_id) : undefined;
                  const leadName = act.lead_operator_id ? opBy.get(act.lead_operator_id)?.full_name : undefined;
                  const crewCount = (act.crew_operator_ids ?? []).filter((id) => opBy.has(id)).length;
                  const statusTone = act.status === 'verified' ? 'ok' : act.status === 'flagged' ? 'danger' : 'info';
                  const isResubmitted = act.status === 'submitted' && Boolean(act.review_note);
                  const isSelected = selectedActivityId === act.id;
                  const isFocused = focusedRowIdx === rowIdx;
                  const canBulkCheck = p.canVerifyActivity && !act.is_sample && act.status !== 'verified';
                  const isChecked = canBulkCheck && selectedIdSet.has(act.id);
                  const siteLabel = `${area ? area.code : 'Unassigned'}${act.site_or_well ? ` — ${act.site_or_well}` : ''}`;
                  return (
                    <div key={act.id} className="activity-swipe-wrap">
                      {canBulkCheck && (
                        <div className="activity-swipe-reveal" aria-hidden="true">
                          ✓ Verify
                        </div>
                      )}
                      <div
                        className={`activity-list-row${p.canVerifyActivity ? ' has-select' : ''}${isSelected ? ' is-selected' : ''}${isFocused ? ' is-focused' : ''}`}
                        {...getRowTouchHandlers(act, rowIdx, canBulkCheck)}
                      >
                      {p.canVerifyActivity && (
                        <span className="activity-list-select" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${def?.label ?? act.activity_type} at ${siteLabel}`}
                            checked={isChecked}
                            disabled={!canBulkCheck}
                            onChange={(e) => {
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? prev.includes(act.id)
                                    ? prev
                                    : [...prev, act.id]
                                  : prev.filter((id) => id !== act.id),
                              );
                            }}
                          />
                        </span>
                      )}
                      <span className="activity-list-time">{fmtTimeManila(act.completed_at ?? act.created_at)}</span>
                      <span className="activity-list-type">
                        <span
                          className="activity-list-dot"
                          aria-hidden="true"
                          style={{ background: def?.color ?? 'var(--primary)' }}
                        />
                        <span className="truncate">{def?.label ?? act.activity_type}</span>
                      </span>
                      <span className="activity-list-site" title={siteLabel}>{siteLabel}</span>
                      <span className="activity-list-lead">
                        {leadName ?? 'Unspecified'}{crewCount > 0 ? ` +${crewCount}` : ''}
                      </span>
                      <span className="row-xs">
                        {isResubmitted && <Badge size="sm" tone="warn">Revised</Badge>}
                        <Badge size="sm" tone={statusTone}>
                          {act.status.charAt(0).toUpperCase() + act.status.slice(1)}
                        </Badge>
                      </span>
                      <span className="activity-list-actions" onClick={(e) => e.stopPropagation()}>
                        {canBulkCheck && (
                          <button
                            type="button"
                            className="btn btn-xs btn-outline-verify"
                            onClick={() => void updateActivityVerification(act, 'verified')}
                          >
                            Verify
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => setSelectedActivityId(act.id)}
                        >
                          Details
                        </button>
                      </span>
                    </div>
                    {act.status === 'flagged' && act.review_note && (
                      <div className="activity-flag-note-row">
                        <span>
                          <b>Supervisor Note:</b> {act.review_note}
                        </span>
                        {canEditActivity(act, p.userId, p.isAdmin) && (
                          <button
                            type="button"
                            className="btn btn-xs btn-primary"
                            onClick={() => {
                              setLinkedJoForLog(null);
                              setEditingActivity(act);
                              setLoggerOpen(true);
                            }}
                          >
                            Fix &amp; Resubmit
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>

              <div className="desktop-only text-muted-xs" style={{ paddingLeft: 4 }}>
                J/K move · Enter open{p.canVerifyActivity ? ' · V verify · X select' : ''}
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 340px), 1fr))', gap: 12 }}>
              {filteredActivities.map((act) => renderFeedCard(act))}
            </div>
          )}
        </div>
      )}

      {tab === 'routes' && (
        <ActivitiesRoutesTab
          date={p.date}
          canVerifyActivity={p.canVerifyActivity}
          isAdmin={p.isAdmin}
          orgId={p.orgId}
          canManageRouteBases={p.canManagePmLocations ?? p.isAdmin}
          routeBases={routeBases}
          routeBasesTableReady={p.routeBasesTableReady ?? true}
          onRouteBasesChange={setRouteBases}
          operatorId={p.operatorId}
          operators={p.operators}
          areas={p.areas}
          activities={activities}
        />
      )}

      {tab === 'job-orders' && (
        <JobOrdersTab
          orgId={p.orgId} userId={p.userId} canManageJo={canManageJo} canManageRealJo={p.isAdmin} canLogActivity={p.canLogActivity} canLogSample={p.canLogSampleActivity} role={p.role} userSignatureData={mySignature}
          joFilter={joFilter} onChangeJoFilter={setJoFilter} filteredJobOrders={filteredJobOrders} operators={p.operators} stationAreas={stationAreas} opBy={opBy} areaBy={areaBy}
          onJobOrderCreated={(jo) => setJobOrders((prev) => [jo, ...prev])}
          onJobOrderUpdated={(jo) => setJobOrders((prev) => prev.map((x) => (x.id === jo.id ? jo : x)))}
          onFulfillJobOrder={(jo) => { setLinkedJoForLog(jo); setLoggerLeadOpId(jo.assigned_operator_ids?.[0] ?? p.operatorId); setLoggerOpen(true); }}
          onPrintJobOrder={(jo) => setPrintState({ mode: 'activity', jobOrder: jo })} onBannerMsg={handleExternalBannerMsg}
        />
      )}

      {tab === 'handovers' && (
        <ShiftHandoversTab
          orgId={p.orgId} userId={p.userId} operatorId={p.operatorId} date={p.date} canLogHandover={canLogHandover} canLogRealHandover={p.canLogActivity} canLogSample={p.canLogSampleActivity}
          dateActivities={dateActivities} idleOnDutyCount={idleOnDutyCount} openHighJos={openHighJos} overduePms={overduePms}
          handovers={handovers} operators={p.operators} stationAreas={stationAreas} opBy={opBy} areaBy={areaBy}
          onHandoverCreated={(ho) => setHandovers((prev) => [ho, ...prev])} onBannerMsg={handleExternalBannerMsg}
        />
      )}

      {tab === 'pavia-plant' && (
        <ActivitiesPaviaPlantTab
          openReadingOnMount={openPaviaLogOnMount}
          anchorDate={p.date}
          today={p.today}
          orgId={p.orgId}
          orgName={p.orgName}
          userId={p.userId}
          role={p.role}
          operatorId={p.operatorId}
          canLogReadings={p.canLogActivity || p.isAdmin || p.role === 'manager'}
          canManageCosts={p.isAdmin || p.role === 'manager'}
          canLogActivity={p.canLogActivity}
          canLogSampleActivity={p.canLogSampleActivity}
          operators={p.operators}
          areas={p.areas}
          shifts={p.shifts}
          assignments={dateAssignments}
          pmLocations={pmLocations}
          canManagePmLocations={p.canManagePmLocations ?? p.isAdmin}
          onPmLocationAdded={(row) => setPmLocations((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]))}
          onTodayReadingSaved={() => setPaviaTodayDone(true)}
        />
      )}

      {tab === 'kpis' && p.canVerifyActivity && (
        <ActivitiesKpiTab anchorDate={p.date} operators={p.operators} areas={p.areas} shifts={p.shifts} />
      )}

      {tab === 'water-loss' && p.canVerifyActivity && (
        <ActivitiesWaterLossTab
          anchorDate={p.date}
          orgName={p.orgName}
          operators={p.operators}
          profiles={p.profiles}
          areas={p.areas}
          pmLocations={pmLocations}
        />
      )}

      {(p.canLogActivity || p.canLogSampleActivity) && loggerOpen && (
        <ActivityLoggerModal
          open={loggerOpen} role={p.role} sampleOnly={!p.canLogActivity} canLogSample={Boolean(p.canLogSampleActivity)}
          onClose={() => { setLoggerOpen(false); setLinkedJoForLog(null); setEditingActivity(null); }}
          onQueuedOffline={async (
            payload: Record<string, unknown>,
            opts?: { editingId?: string | null; expectedUpdatedAt?: string | null },
          ) => {
            await enqueueOfflineActivity(payload, p.userId, opts);
          }}
          onSaved={(act, opts) => {
            if (!opts?.offline) {
              setActivities((prev) => (prev.some((x) => x.id === act.id) ? prev.map((x) => (x.id === act.id ? act : x)) : [act, ...prev]));
              handleExternalBannerMsg(opts?.linkedWarning ?? (editingActivity ? 'Activity updated.' : 'Activity logged.'));
            } else if (opts?.linkedWarning) {
              handleExternalBannerMsg(opts.linkedWarning);
            }
            if (linkedJoForLog && !act.is_sample && !opts?.offline) {
              setJobOrders((prev) => prev.map((j) => (j.id === linkedJoForLog.id ? { ...j, status: 'completed', completed_at: new Date().toISOString(), ...(opts?.tatJustification ? { tat_justification: opts.tatJustification } : {}) } : j)));
            }
          }}
          orgId={p.orgId} userId={p.userId} operatorId={p.operatorId} userSignatureData={mySignature} date={p.date} operators={p.operators} areas={p.areas}
          shifts={p.shifts} assignments={dateAssignments} initialLeadOperatorId={loggerLeadOpId} linkedJobOrder={linkedJoForLog} editingActivity={editingActivity}
          editingReviewerName={editingActivity ? resolveActivityReviewer(editingActivity, profileById)?.name ?? null : null}
          pmLocations={pmLocations}
          gensets={p.gensets}
          canManagePmLocations={p.canManagePmLocations ?? p.isAdmin}
          onPmLocationAdded={(row) => setPmLocations((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]))}
        />
      )}

      {printState && (
        <PrintableActivityReport mode={printState.mode} orgName={p.orgName} activity={printState.activity} jobOrder={printState.jobOrder} operators={p.operators} profiles={p.profiles} areas={p.areas} shifts={p.shifts} onClose={() => setPrintState(null)} />
      )}

      <SlideOver
        open={Boolean(selectedActivity) && !loggerOpen && !pendingDeleteAct && !printState}
        onClose={() => setSelectedActivityId(null)}
        title={selectedActivity ? (ACTIVITY_BY_ID[selectedActivity.activity_type]?.label ?? selectedActivity.activity_type) : ''}
        titleId="activity-detail-slideover-title"
        subtitle={
          selectedActivity
            ? `${formatShortDayDate(selectedActivity.activity_date)} · ${fmtTimeManila(selectedActivity.completed_at ?? selectedActivity.created_at)}`
            : undefined
        }
        size="md"
        footer={
          selectedActivity ? (
            <ActivityDetailFooter
              act={selectedActivity}
              canVerifyActivity={p.canVerifyActivity}
              canEdit={canEditActivity(selectedActivity, p.userId, p.isAdmin)}
              canDelete={canDeleteActivity(selectedActivity, p.userId, p.isAdmin)}
              isFlagging={flaggingId === selectedActivity.id}
              onVerify={() => void updateActivityVerification(selectedActivity, 'verified')}
              onToggleFlag={() => {
                setFlaggingId(flaggingId === selectedActivity.id ? null : selectedActivity.id);
                setFlagReason('');
              }}
              onTogglePhotoHold={() => void togglePhotoHold(selectedActivity)}
              onPrint={(mode) => setPrintState({ mode, activity: selectedActivity })}
              onEdit={() => {
                setLinkedJoForLog(null);
                setEditingActivity(selectedActivity);
                setLoggerOpen(true);
              }}
              onDelete={() => setPendingDeleteAct(selectedActivity)}
            />
          ) : undefined
        }
      >
        {selectedActivity && (
          <ActivityDetailPanel
            act={selectedActivity}
            area={selectedActivity.area_code_id ? areaBy.get(selectedActivity.area_code_id) : undefined}
            leadName={selectedActivity.lead_operator_id ? opBy.get(selectedActivity.lead_operator_id)?.full_name : undefined}
            crewNames={(selectedActivity.crew_operator_ids ?? []).map((id) => opBy.get(id)?.full_name).filter(Boolean) as string[]}
            reviewer={resolveActivityReviewer(selectedActivity, profileById)}
            isFlagging={flaggingId === selectedActivity.id}
            flagReason={flagReason}
            onFlagReasonChange={setFlagReason}
            onCancelFlag={() => {
              setFlaggingId(null);
              setFlagReason('');
            }}
            onConfirmFlag={() => void updateActivityVerification(selectedActivity, 'flagged', flagReason)}
          />
        )}
      </SlideOver>

      {verifyUndoToast && (
        <div role="status" aria-live="polite" className="row-md undo-toast undo-toast-surface">
          <span>{verifyUndoToast.label}</span>
          <button type="button" className="btn btn-sm font-bold" onClick={() => void undoLastVerify()}>
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss undo notification"
            onClick={() => setVerifyUndoToast(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 14,
              padding: '2px 4px',
            }}
          >
            ✕
          </button>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteAct !== null} title="Delete activity log?"
        description="This permanently removes the activity log from the feed. This action cannot be undone."
        confirmLabel={deletingAct ? 'Deleting…' : 'Delete log'} tone="danger" busy={deletingAct}
        onCancel={() => setPendingDeleteAct(null)}
        onConfirm={() => { if (pendingDeleteAct) void handleDeleteActivity(pendingDeleteAct); }}
      />
    </div>
  );
}
