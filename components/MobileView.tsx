'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OngoingWork, useRestoration } from './activities/OngoingWork';
import type { FacilityStatus } from '@/lib/facility-outage';
import { useRouter } from 'next/navigation';
import ActivityLoggerModal, { type LinkedPmTask } from '@/components/ActivityLoggerModal';
import PmCompleteModal from '@/components/PmCompleteModal';
import MobileActivitiesAndSchedule, { type MobileArea, type MobileOp, type MobileShift } from '@/components/MobileActivitiesAndSchedule';
import MobileTaskCard, { type MobileActType, type MobileTask } from '@/components/MobileTaskCard';
import {
  buildMobileScheduleList,
  computeMyShiftSummary,
  useMobileViewSync,
  type MobileAssignment,
  type MobileStandby,
} from '@/components/mobile/useMobileViewSync';
import {
  MobileViewHeaderAndTasks,
  type MobileSyncStatus,
  type MobileUndoToastState,
} from '@/components/mobile/MobileViewHeaderAndTasks';
import { ACTIVITY_BY_ID, type DailyActivityRow } from '@/lib/activity-types';
import { flaggedForMe, mergeReviewRows, sortForReview } from '@/lib/activity-review-queue';
import { resolveActivityReviewer, type ActivityProfileLookup } from '@/lib/activity-report-parameters';
import { formatShortDayDate } from '@/lib/date';
import { formatShiftCode } from '@/lib/roster-helpers';
import { isNetworkErrorMessage } from '@/lib/error-utils';
import { enqueueOfflineActivity, enqueueOfflineMutation } from '@/lib/offline-queue';
import { updateMobilePmTaskStatus } from '@/lib/browser/activity-ops-api';
import { buildPmActualPerformerIds } from '@/lib/pm-credit';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';

export default function MobileView(p: {
  date: string;
  today: string;
  nowMinutes: number;
  orgId?: string;
  userId?: string;
  role: string;
  operatorId: string | null;
  canClosePm: boolean;
  canLogActivity?: boolean;
  canLogSampleActivity?: boolean;
  canVerifyActivity?: boolean;
  paviaTodayReadingLogged?: boolean | null;
  userSignatureData?: string | null;
  operators: MobileOp[];
  profiles?: ActivityProfileLookup[];
  shifts: MobileShift[];
  areas: MobileArea[];
  assignments: MobileAssignment[];
  yesterdayAssignments: MobileAssignment[];
  standby: MobileStandby[];
  tasks: MobileTask[];
  activityTypes: MobileActType[];
  onWorkChanged?: () => void;
  unassignedWork?: import('@/lib/ongoing-work').UnassignedWork[];
  facilityStatuses?: FacilityStatus[];
  ongoingOrders?: import('@/lib/ongoing-work').WorkOrder[];
  initialActivities?: DailyActivityRow[];
  /** Flagged + resubmitted logs from the last 14 days (any day), for the field banner. */
  initialReviewQueue?: DailyActivityRow[];
  pmLocations?: PmLocationRow[];
  gensets?: GensetRow[];
  snapshotSavedAt?: string | null;
  canManagePmLocations?: boolean;
  onPmLocationAdded?: (row: PmLocationRow) => void;
  disableSnapshotSave?: boolean;
  syncStatus?: MobileSyncStatus;
  error: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<'tasks' | 'activities' | 'schedule'>('tasks');
  const [tasks, setTasks] = useState<MobileTask[]>(p.tasks);
  const [activities, setActivities] = useState<DailyActivityRow[]>(p.initialActivities ?? []);
  const [pmLocations, setPmLocations] = useState<PmLocationRow[]>(p.pmLocations ?? []);
  const restoration = useRestoration();
  const [loggerOpen, setLoggerOpen] = useState(false);
  const [linkedPmForLog, setLinkedPmForLog] = useState<LinkedPmTask | null>(null);
  const [editingActivity, setEditingActivity] = useState<DailyActivityRow | null>(null);
  const [taskFilter, setTaskFilter] = useState<'open' | 'done' | 'all'>('open');
  const [selectedOp, setSelectedOp] = useState<string>(p.operatorId ?? '');
  const [search, setSearch] = useState('');
  const [showFieldTools, setShowFieldTools] = useState(false);
  const [remarksDraft, setRemarksDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const [msg, setMsg] = useState(p.error);
  const [nowMinutes, setNowMinutes] = useState(p.nowMinutes);
  const [online, setOnline] = useState(true);
  const [liveToday, setLiveToday] = useState(p.today);
  const [undoToast, setUndoToast] = useState<MobileUndoToastState | null>(null);
  const [completeModal, setCompleteModal] = useState<{ task: MobileTask; mode: 'complete' | 'edit' } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Flagged/resubmitted logs from other days (the day list above holds only p.date).
  const [reviewRows, setReviewRows] = useState<DailyActivityRow[]>(p.initialReviewQueue ?? []);
  // Flagged logs fixed while offline: hidden from the banner until the queued save syncs.
  const [fixedOffline, setFixedOffline] = useState<ReadonlySet<string>>(new Set());
  const [mySignature, setMySignature] = useState<string | null>(p.userSignatureData ?? null);

  useEffect(() => setPmLocations(p.pmLocations ?? []), [p.pmLocations]);
  useEffect(() => setTasks(p.tasks), [p.tasks]);
  useEffect(() => setActivities(p.initialActivities ?? []), [p.initialActivities]);
  useEffect(() => setReviewRows(p.initialReviewQueue ?? []), [p.initialReviewQueue]);
  useEffect(() => setMySignature(p.userSignatureData ?? null), [p.userSignatureData]);
  useEffect(() => () => { if (undoTimerRef.current) clearTimeout(undoTimerRef.current); }, []);

  const handleRefreshRoute = useCallback(() => router.refresh(), [router]);

  useMobileViewSync({
    date: p.date, today: p.today, orgId: p.orgId, userId: p.userId, role: p.role, operatorId: p.operatorId,
    canClosePm: p.canClosePm,
    canLogActivity: p.canLogActivity,
    canLogSampleActivity: p.canLogSampleActivity,
    canVerifyActivity: p.canVerifyActivity,
    operators: p.operators,
    shifts: p.shifts,
    areas: p.areas,
    assignments: p.assignments,
    yesterdayAssignments: p.yesterdayAssignments,
    standby: p.standby,
    tasks,
    activityTypes: p.activityTypes,
    activities,
    reviewRows,
    pmLocations,
    gensets: p.gensets,
    canManagePmLocations: p.canManagePmLocations,
    disableSnapshotSave: p.disableSnapshotSave,
    error: p.error,
    online,
    onRefreshRoute: handleRefreshRoute,
    setTasks,
    setActivities,
    setReviewRows,
    setFixedOffline,
    setMySignature,
    setNowMinutes,
    setLiveToday,
    setOnline,
  });

  const opBy = useMemo(() => new Map(p.operators.map((o) => [o.id, o])), [p.operators]);
  const shiftBy = useMemo(() => new Map(p.shifts.map((s) => [s.id, s])), [p.shifts]);
  const areaBy = useMemo(() => new Map(p.areas.map((a) => [a.id, a])), [p.areas]);
  const asgBy = useMemo(() => new Map(p.assignments.map((a) => [a.operator_id, a])), [p.assignments]);
  const prevAsgBy = useMemo(() => new Map(p.yesterdayAssignments.map((a) => [a.operator_id, a])), [p.yesterdayAssignments]);
  const sbBy = useMemo(() => new Map(p.standby.map((s) => [s.operator_id, s.standby_type])), [p.standby]);
  const actBy = useMemo(() => new Map(p.activityTypes.map((a) => [a.code, a])), [p.activityTypes]);

  const scheduleList = useMemo(
    () =>
      buildMobileScheduleList({
        operators: p.operators,
        search,
        date: p.date,
        today: p.today,
        nowMinutes,
        asgBy,
        prevAsgBy,
        shiftBy,
        areaBy,
        sbBy,
      }),
    [areaBy, asgBy, nowMinutes, p.date, p.operators, p.today, prevAsgBy, sbBy, search, shiftBy],
  );

  const scopedTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (selectedOp && !t.assigned_operator_ids.includes(selectedOp) && !(t.completed_by_operator_ids ?? []).includes(selectedOp)) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.locations.some((l) => l.toLowerCase().includes(q)) ||
        (t.asset ?? '').toLowerCase().includes(q) ||
        (t.remarks ?? '').toLowerCase().includes(q)
      );
    });
  }, [search, selectedOp, tasks]);

  const delayedTasks = useMemo(() => scopedTasks.filter((t) => t.status !== 'done' && t.scheduled_date < p.today), [p.today, scopedTasks]);
  const upcomingTasks = useMemo(() => scopedTasks.filter((t) => t.status !== 'done' && t.scheduled_date >= p.today), [p.today, scopedTasks]);
  const completedTasks = useMemo(() => scopedTasks.filter((t) => t.status === 'done').sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date)), [scopedTasks]);
  const dueTodayCount = useMemo(() => upcomingTasks.filter((t) => t.scheduled_date === p.today).length, [p.today, upcomingTasks]);

  const mobileFilteredTasks = useMemo(() => {
    if (taskFilter === 'open') return [...delayedTasks, ...upcomingTasks];
    if (taskFilter === 'done') return completedTasks;
    return scopedTasks;
  }, [completedTasks, delayedTasks, scopedTasks, taskFilter, upcomingTasks]);

  const scopedActivities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortForReview(activities).filter((a) => {
      if (!p.canVerifyActivity) {
        const isMine =
          (p.userId && a.logged_by === p.userId) ||
          (p.operatorId && (a.lead_operator_id === p.operatorId || (a.crew_operator_ids ?? []).includes(p.operatorId)));
        if (!isMine) return false;
      } else if (selectedOp) {
        if (a.lead_operator_id !== selectedOp && !(a.crew_operator_ids ?? []).includes(selectedOp)) return false;
      }
      if (!q) return true;
      const metaLabel = (ACTIVITY_BY_ID[a.activity_type]?.label ?? a.activity_type).toLowerCase();
      const areaLabel = (a.area_code_id ? areaBy.get(a.area_code_id)?.code ?? '' : '').toLowerCase();
      return metaLabel.includes(q) || areaLabel.includes(q) || (a.site_or_well ?? '').toLowerCase().includes(q) || (a.block_lot ?? '').toLowerCase().includes(q) || (a.notes ?? '').toLowerCase().includes(q);
    });
  }, [activities, areaBy, search, selectedOp, p.canVerifyActivity, p.userId, p.operatorId]);

  const myFlagged = useMemo(
    () => flaggedForMe(mergeReviewRows(reviewRows, activities), p.userId, p.role === 'admin').filter((a) => !fixedOffline.has(a.id)),
    [reviewRows, activities, fixedOffline, p.userId, p.role],
  );

  async function toggleTaskStatus(
    t: MobileTask,
    nextStatus: MobileTask['status'],
    opts?: { completedAt?: string | null; completedByIds?: string[]; remarks?: string | null; showUndo?: boolean },
  ) {
    if (!p.canClosePm) return;
    setBusyId(t.id);
    setMsg('');
    const prevStatus = t.status;
    const prevCompletedAt = t.completed_at;
    const prevCompletedByIds = t.completed_by_operator_ids ?? [];
    const prevRemarks = t.remarks;
    const nextRemarks = opts?.remarks !== undefined ? opts.remarks : remarksDraft[t.id] !== undefined ? remarksDraft[t.id].trim() || null : t.remarks;
    const completedAt = opts?.completedAt !== undefined ? opts.completedAt : nextStatus === 'done' ? p.today : null;
    const nextCompletedByIds = nextStatus === 'done' ? (opts?.completedByIds ?? t.completed_by_operator_ids ?? []) : (opts?.completedByIds ?? []);
    const basePayload = { status: nextStatus, completed_at: completedAt, remarks: nextRemarks };

    const queuePmOffline = async () => {
      await enqueueOfflineMutation({
        kind: 'pm_task_status',
        targetId: t.id,
        expectedStatus: prevStatus,
        ownerUserId: p.userId,
        payload: {
          taskTitle: t.title,
          ...basePayload,
          completed_by_operator_ids: nextCompletedByIds,
        },
      });
      setBusyId('');
      setCompleteModal(null);
      const optimisticTask: MobileTask = {
        ...t,
        status: nextStatus,
        completed_at: completedAt,
        completed_by_operator_ids: nextCompletedByIds,
        remarks: nextRemarks,
      };
      setTasks((list) => list.map((x) => (x.id === t.id ? optimisticTask : x)));
      setMsg('Saved offline — PM task update will sync when signal returns.');
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await queuePmOffline();
      return;
    }

    const { error: errText } = await updateMobilePmTaskStatus(
      t.id,
      basePayload,
      nextCompletedByIds,
    );

    if (errText) {
      if ((typeof navigator !== 'undefined' && !navigator.onLine) || isNetworkErrorMessage(errText)) {
        await queuePmOffline();
        return;
      }
      setBusyId('');
      setMsg(errText);
      return;
    }

    setBusyId('');
    setCompleteModal(null);
    const updatedTask: MobileTask = { ...t, status: nextStatus, completed_at: completedAt, completed_by_operator_ids: nextCompletedByIds, remarks: nextRemarks };
    setTasks((list) => list.map((x) => (x.id === t.id ? updatedTask : x)));

    if (nextStatus === 'done' && opts?.showUndo !== false && p.role !== 'operator') {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoToast({ task: updatedTask, prevStatus, prevCompletedAt, prevCompletedByIds, prevRemarks });
      undoTimerRef.current = setTimeout(() => setUndoToast(null), 6000);
    } else if (opts?.showUndo === false) {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      setUndoToast(null);
    }
  }

  function renderTaskCard(t: MobileTask) {
    return (
      <MobileTaskCard
        key={t.id}
        task={t}
        today={p.today}
        role={p.role}
        operatorId={p.operatorId}
        canClosePm={p.canClosePm}
        canLogActivity={p.canLogActivity}
        actTypeMeta={actBy.get(t.activity_type)}
        opBy={opBy}
        remarksValue={remarksDraft[t.id] ?? t.remarks ?? ''}
        onRemarksChange={(val) => setRemarksDraft((r) => ({ ...r, [t.id]: val }))}
        busy={busyId === t.id}
        onOpenLogger={(task) => { setLinkedPmForLog(task); setLoggerOpen(true); }}
        onOpenCompleteModal={(task, mode) => setCompleteModal({ task, mode })}
        onReopenTask={(task) => void toggleTaskStatus(task, 'planned', { completedByIds: [] })}
      />
    );
  }

  const isStaleOfflineDate = !online && p.date !== liveToday;
  const effectiveLogDate = editingActivity ? editingActivity.activity_date : isStaleOfflineDate ? liveToday : p.date;
  const showFieldQuickBar = p.role === 'operator' || Boolean(p.operatorId);
  const { myStandby, myIsOff, myShiftLabel, myGreeting } = computeMyShiftSummary({
    operatorId: p.operatorId, date: p.date, asgBy, shiftBy, areaBy, sbBy, opBy, formatShortDayDate, formatShiftCode,
  });
  const nextUpTask = delayedTasks[0] ?? upcomingTasks[0] ?? null;
  const remainingMobileTasks =
    nextUpTask && taskFilter !== 'done'
      ? mobileFilteredTasks.filter((t) => t.id !== nextUpTask.id)
      : mobileFilteredTasks;
  const myOpenCount = useMemo(() => {
    const open = tasks.filter((t) => t.status !== 'done');
    if (!p.operatorId) return open.length;
    return open.filter((t) => t.assigned_operator_ids.includes(p.operatorId!)).length;
  }, [tasks, p.operatorId]);
  const myLogsCount = useMemo(() => {
    return activities.filter(
      (a) =>
        (p.userId && a.logged_by === p.userId) ||
        (p.operatorId && (a.lead_operator_id === p.operatorId || (a.crew_operator_ids ?? []).includes(p.operatorId))),
    ).length;
  }, [activities, p.userId, p.operatorId]);

  return (
    <div className="tasks-shell stack-sm">
      <h1 className="sr-only">Tasks, Field Logs and Schedule</h1>

      {tab !== 'schedule' && <OngoingWork unassigned={p.unassignedWork} facilities={p.facilityStatuses} orders={p.ongoingOrders}
        restore={p.canLogActivity ? facility => { restoration.start(facility); setLinkedPmForLog(null); setLoggerOpen(true); } : undefined} />}
      <MobileViewHeaderAndTasks
        date={p.date}
        today={p.today}
        liveToday={liveToday}
        isStaleOfflineDate={isStaleOfflineDate}
        orgId={p.orgId}
        role={p.role}
        operatorId={p.operatorId}
        canClosePm={p.canClosePm}
        canLogActivity={p.canLogActivity}
        canLogSampleActivity={p.canLogSampleActivity}
        canVerifyActivity={p.canVerifyActivity}
        paviaTodayReadingLogged={p.paviaTodayReadingLogged}
        syncStatus={p.syncStatus}
        myGreeting={myGreeting}
        myShiftLabel={myShiftLabel}
        myIsOff={myIsOff}
        myStandby={myStandby}
        myOpenCount={myOpenCount}
        myLogsCount={myLogsCount}
        tab={tab}
        onTabChange={setTab}
        taskFilter={taskFilter}
        onTaskFilterChange={setTaskFilter}
        showFieldTools={showFieldTools}
        onToggleFieldTools={() => setShowFieldTools((v) => !v)}
        showFieldQuickBar={showFieldQuickBar}
        search={search}
        onSearchChange={setSearch}
        selectedOp={selectedOp}
        onSelectedOpChange={setSelectedOp}
        operators={p.operators}
        profiles={p.profiles}
        msg={msg}
        myFlagged={myFlagged}
        onFixFlagged={(act) => {
          setLinkedPmForLog(null);
          setEditingActivity(act);
          setLoggerOpen(true);
        }}
        delayedTasks={delayedTasks}
        upcomingTasks={upcomingTasks}
        completedTasks={completedTasks}
        dueTodayCount={dueTodayCount}
        scopedActivitiesCount={scopedActivities.length}
        nextUpTask={nextUpTask}
        remainingMobileTasks={remainingMobileTasks}
        renderTaskCard={renderTaskCard}
        onOpenNewLog={() => { setLinkedPmForLog(null); setLoggerOpen(true); }}
        onOpenLinkedLog={(linked) => { setLinkedPmForLog(linked); setLoggerOpen(true); }}
        onCompleteNextTask={(task) => setCompleteModal({ task, mode: 'complete' })}
        undoToast={undoToast}
        onUndoTask={(toast) =>
          void toggleTaskStatus(toast.task, toast.prevStatus, {
            completedAt: toast.prevCompletedAt,
            completedByIds: toast.prevCompletedByIds,
            remarks: toast.prevRemarks,
            showUndo: false,
          })
        }
        onDismissUndo={() => setUndoToast(null)}
      />

      {(tab === 'activities' || tab === 'schedule') && (
        <MobileActivitiesAndSchedule
          tab={tab} date={p.date} today={p.today} role={p.role} userId={p.userId} operatorId={p.operatorId}
          canLogActivity={p.canLogActivity} canLogSampleActivity={p.canLogSampleActivity}
          scopedActivities={scopedActivities} scheduleList={scheduleList} opBy={opBy} areaBy={areaBy} profiles={p.profiles}
          onEditActivity={(act) => { setLinkedPmForLog(null); setEditingActivity(act); setLoggerOpen(true); }}
          onActivityDeleted={(actId) => { setActivities(prev => prev.filter(x => x.id !== actId)); p.onWorkChanged?.(); }}
          onNavigateDate={(nextDate) => router.push(`/field?d=${nextDate}`)} onError={setMsg}
        />
      )}

      {(p.canLogActivity || p.canLogSampleActivity) && p.orgId && loggerOpen && (
        <ActivityLoggerModal {...restoration.fields}
          onTimeCorrected={(date) => { if (p.onWorkChanged) p.onWorkChanged(); else if (date === p.date) router.refresh(); else router.push(`/field?d=${date}`); }}
          open={loggerOpen} sampleOnly={!p.canLogActivity} canLogSample={Boolean(p.canLogSampleActivity)}
          onClose={() => { restoration.reset(); setLoggerOpen(false); setLinkedPmForLog(null); setEditingActivity(null); }}
          onQueuedOffline={async (
            payload: Record<string, unknown>,
            opts?: { editingId?: string | null; expectedUpdatedAt?: string | null },
          ) => {
            await enqueueOfflineActivity(payload, p.userId, opts);
          }}
          onSaved={(act, opts) => {
            if (!opts?.offline) {
              if (act.activity_type === 'facility_outage' || act.details?.workOngoing || editingActivity?.details?.workOngoing) p.onWorkChanged?.();
              if (act.activity_date === p.date) {
                setActivities((prev) => (prev.some((x) => x.id === act.id) ? prev.map((x) => (x.id === act.id ? act : x)) : [act, ...prev]));
              }
              setReviewRows((prev) => (prev.some((x) => x.id === act.id) ? prev.map((x) => (x.id === act.id ? act : x)) : prev));
            } else if (editingActivity?.status === 'flagged') {
              const fixedId = editingActivity.id;
              setFixedOffline((prev) => new Set(prev).add(fixedId));
            }
            if (opts?.linkedWarning) {
              setMsg(opts.linkedWarning);
            }
            const completedPmId = act.pm_task_id ?? linkedPmForLog?.id ?? null;
            if (completedPmId && !act.is_sample && !opts?.offline && !opts?.pmUpdateFailed) {
              const performedByIds = opts?.completedByIds ?? buildPmActualPerformerIds(act.lead_operator_id, act.crew_operator_ids);
              setTasks((prev) =>
                prev.map((x) =>
                  x.id === completedPmId
                    ? { ...x, status: 'done', completed_at: effectiveLogDate, completed_by_operator_ids: performedByIds, remarks: act.notes || x.remarks }
                    : x,
                ),
              );
            }
          }}
          orgId={p.orgId} userId={p.userId ?? ''} role={p.role} operatorId={p.operatorId} userSignatureData={mySignature} date={effectiveLogDate}
          operators={p.operators} areas={p.areas} shifts={p.shifts} assignments={p.assignments}
          linkedPmTask={linkedPmForLog} pmActivityTypes={p.activityTypes} editingActivity={editingActivity}
          editingReviewerName={
            editingActivity
              ? resolveActivityReviewer(editingActivity, new Map((p.profiles ?? []).map((u) => [u.id, u])))?.name ?? null
              : null
          }
          pmLocations={pmLocations}
          gensets={p.gensets}
          gensetSnapshotAt={p.snapshotSavedAt}
          canManagePmLocations={Boolean(p.canManagePmLocations)}
          onPmLocationAdded={(row) => {
            setPmLocations((prev) => (prev.some((x) => x.id === row.id) ? prev : [...prev, row]));
            p.onPmLocationAdded?.(row);
          }}
        />
      )}

      <PmCompleteModal
        open={Boolean(completeModal)} mode={completeModal?.mode ?? 'complete'} task={completeModal?.task ?? null}
        operators={p.operators} currentOperatorId={p.operatorId} requireCurrentOperator={p.role === 'operator'}
        initialRemarks={completeModal ? (remarksDraft[completeModal.task.id] ?? completeModal.task.remarks ?? '') : ''}
        busy={Boolean(completeModal && busyId === completeModal.task.id)}
        onCancel={() => setCompleteModal(null)}
        onConfirm={async ({ completedByIds, remarks }) => {
          if (!completeModal) return;
          const target = completeModal.task;
          await toggleTaskStatus(target, 'done', {
            completedAt: target.status === 'done' ? (target.completed_at ?? p.today) : p.today,
            completedByIds, remarks, showUndo: p.role !== 'operator' && completeModal.mode === 'complete',
          });
        }}
      />
    </div>
  );
}
