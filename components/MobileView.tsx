'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { subscribeVisibilityAwareChannel } from '@/lib/supabase/realtime';
import ActivityLoggerModal, { type LinkedPmTask } from '@/components/ActivityLoggerModal';
import PmCompleteModal from '@/components/PmCompleteModal';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import MobileActivitiesAndSchedule, { type MobileArea, type MobileOp, type MobileShift } from '@/components/MobileActivitiesAndSchedule';
import MobileTaskCard, { type MobileActType, type MobileTask } from '@/components/MobileTaskCard';
import { ACTIVITY_BY_ID, type DailyActivityRow } from '@/lib/activity-types';
import MobileFlaggedBanner from '@/components/activities/MobileFlaggedBanner';
import { flaggedForMe, inReviewWindow, mergeReviewRows, sortForReview } from '@/lib/activity-review-queue';
import { resolveActivityReviewer, type ActivityProfileLookup } from '@/lib/activity-report-parameters';
import { formatShortDayDate, manilaToday } from '@/lib/date';
import { formatShiftCode } from '@/lib/roster-helpers';
import { isNetworkErrorMessage } from '@/lib/error-utils';
import { enqueueOfflineActivity, enqueueOfflineMutation, saveFieldReferenceSnapshot } from '@/lib/offline-queue';
import { buildPmActualPerformerIds, isMissingCompletedByColumnError } from '@/lib/pm-credit';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';
import { AlertBanner, Badge, SegmentedTabs } from '@/components/ui';

type Asg = { operator_id: string; shift_type_id: string | null; area_code_id: string | null };
type Standby = { operator_id: string; standby_type: string };

function toMinutes(t: string | null) {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

function isShiftNow(todayShift: MobileShift | undefined, prevShift: MobileShift | undefined, prevIsLeave: boolean, nowMinutes: number) {
  if (todayShift && !todayShift.is_off) {
    const start = toMinutes(todayShift.start_time);
    const end = toMinutes(todayShift.end_time);
    if (start !== null && end !== null) {
      if (end > start && nowMinutes >= start && nowMinutes < end) return true;
      if (end <= start && nowMinutes >= start) return true;
    }
  }
  if (prevShift && !prevShift.is_off && !prevIsLeave) {
    const start = toMinutes(prevShift.start_time);
    const end = toMinutes(prevShift.end_time);
    if (start !== null && end !== null && end <= start && nowMinutes < end) return true;
  }
  return false;
}

function manilaClockMinutes() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return (h % 24) * 60 + m;
}

function toMobileTask(rec: Partial<MobileTask> & { id: string }): MobileTask {
  return {
    id: rec.id,
    activity_type: rec.activity_type ?? 'FLUSH',
    title: rec.title ?? '',
    locations: rec.locations ?? [],
    asset: rec.asset ?? null,
    assigned_operator_ids: rec.assigned_operator_ids ?? [],
    completed_by_operator_ids: rec.completed_by_operator_ids ?? [],
    scheduled_date: rec.scheduled_date ?? '',
    status: (rec.status as MobileTask['status']) ?? 'planned',
    completed_at: rec.completed_at ?? null,
    remarks: rec.remarks ?? null,
  };
}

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
  assignments: Asg[];
  yesterdayAssignments: Asg[];
  standby: Standby[];
  tasks: MobileTask[];
  activityTypes: MobileActType[];
  initialActivities?: DailyActivityRow[];
  /** Flagged + resubmitted logs from the last 14 days (any day), for the field banner. */
  initialReviewQueue?: DailyActivityRow[];
  pmLocations?: PmLocationRow[];
  gensets?: GensetRow[];
  snapshotSavedAt?: string | null;
  canManagePmLocations?: boolean;
  onPmLocationAdded?: (row: PmLocationRow) => void;
  disableSnapshotSave?: boolean;
  syncStatus?: {
    online: boolean;
    snapshotDate: string;
    savedLabel: string;
    refreshing: boolean;
    syncError?: string;
    onRefresh: () => void;
  };
  error: string;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<'tasks' | 'activities' | 'schedule'>('tasks');
  const [tasks, setTasks] = useState<MobileTask[]>(p.tasks);
  const [activities, setActivities] = useState<DailyActivityRow[]>(p.initialActivities ?? []);
  const [pmLocations, setPmLocations] = useState<PmLocationRow[]>(p.pmLocations ?? []);

  useEffect(() => {
    setPmLocations(p.pmLocations ?? []);
  }, [p.pmLocations]);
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
  const [undoToast, setUndoToast] = useState<{
    task: MobileTask;
    prevStatus: MobileTask['status'];
    prevCompletedAt: string | null;
    prevCompletedByIds: string[];
    prevRemarks: string | null;
  } | null>(null);
  const [completeModal, setCompleteModal] = useState<{ task: MobileTask; mode: 'complete' | 'edit' } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => setTasks(p.tasks), [p.tasks]);
  useEffect(() => setActivities(p.initialActivities ?? []), [p.initialActivities]);
  // Flagged/resubmitted logs from other days (the day list above holds only p.date).
  const [reviewRows, setReviewRows] = useState<DailyActivityRow[]>(p.initialReviewQueue ?? []);
  // Flagged logs fixed while offline: hidden from the banner until the queued save syncs.
  const [fixedOffline, setFixedOffline] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setReviewRows(p.initialReviewQueue ?? []), [p.initialReviewQueue]);
  const [mySignature, setMySignature] = useState<string | null>(p.userSignatureData ?? null);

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
    return subscribeVisibilityAwareChannel({
      sb: supabaseBrowser(),
      channelName: 'pm-mobile-tasks',
      onReconnect: () => router.refresh(),
      listeners: [
        {
          table: 'pm_tasks',
          onEvent: (payload) => {
            const rec = (payload.eventType === 'DELETE' ? payload.old : payload.new) as Partial<MobileTask> & { id?: string };
            if (!rec?.id) return;
            if (payload.eventType === 'DELETE') {
              setTasks((prev) => prev.filter((x) => x.id !== rec.id));
              return;
            }
            const nextTask = toMobileTask(rec as Partial<MobileTask> & { id: string });
            setTasks((prev) =>
              prev.some((x) => x.id === nextTask.id)
                ? prev.map((x) => (x.id === nextTask.id ? nextTask : x))
                : [...prev, nextTask].sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date)),
            );
          },
        },
        {
          table: 'daily_activities',
          onEvent: (payload) => {
            const rec = (payload.eventType === 'DELETE' ? payload.old : payload.new) as unknown as DailyActivityRow;
            if (!rec?.id) return;
            if (payload.eventType === 'DELETE') {
              setActivities((prev) => prev.filter((x) => x.id !== rec.id));
              setReviewRows((prev) => prev.filter((x) => x.id !== rec.id));
              return;
            }
            if (rec.activity_date !== p.date) {
              if (inReviewWindow(rec.activity_date, p.today)) {
                setReviewRows((prev) => (prev.some((x) => x.id === rec.id) ? prev.map((x) => (x.id === rec.id ? rec : x)) : [...prev, rec]));
              }
              return;
            }
            setActivities((prev) => (prev.some((x) => x.id === rec.id) ? prev.map((x) => (x.id === rec.id ? rec : x)) : [rec, ...prev]));
          },
        },
      ],
    });
  }, [p.date, p.today, router]);

  useEffect(() => {
    const syncClockAndOnline = () => {
      setNowMinutes(manilaClockMinutes());
      setLiveToday(manilaToday());
      if (typeof navigator !== 'undefined') setOnline(navigator.onLine);
    };
    syncClockAndOnline();
    const id = setInterval(syncClockAndOnline, 60_000);
    const onOnline = () => {
      setOnline(true);
      setLiveToday(manilaToday());
    };
    const onOffline = () => {
      setOnline(false);
      setLiveToday(manilaToday());
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncClockAndOnline();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (p.disableSnapshotSave) return;
    if (!p.userId || !p.orgId || p.error || !online) return;
    void saveFieldReferenceSnapshot({
      userId: p.userId,
      orgId: p.orgId,
      role: p.role,
      operatorId: p.operatorId,
      canClosePm: p.canClosePm,
      canLogActivity: Boolean(p.canLogActivity),
      canLogSampleActivity: Boolean(p.canLogSampleActivity),
      canVerifyActivity: Boolean(p.canVerifyActivity),
      savedAt: new Date().toISOString(),
      snapshotDate: p.date,
      operators: p.operators,
      shifts: p.shifts,
      areas: p.areas,
      assignments: p.assignments,
      yesterdayAssignments: p.yesterdayAssignments,
      standby: p.standby,
      tasks,
      activityTypes: p.activityTypes,
      recentActivities: activities,
      reviewQueue: reviewRows,
      pmLocations,
      gensets: p.gensets,
      canManagePmLocations: Boolean(p.canManagePmLocations),
    });
  }, [
    p.disableSnapshotSave, p.userId, p.orgId, p.error, online, p.role, p.operatorId,
    p.canClosePm, p.canLogActivity, p.canLogSampleActivity, p.canVerifyActivity,
    p.date, p.operators, p.shifts, p.areas, p.assignments, p.yesterdayAssignments,
    p.standby, tasks, p.activityTypes, activities, reviewRows, pmLocations, p.gensets, p.canManagePmLocations,
  ]);

  useEffect(() => () => { if (undoTimerRef.current) clearTimeout(undoTimerRef.current); }, []);

  useEffect(() => {
    const onSynced = (ev: Event) => {
      const rows = (ev as CustomEvent<{ rows?: DailyActivityRow[] }>).detail?.rows;
      if (!Array.isArray(rows) || rows.length === 0) return;
      const syncedIds = new Set(rows.map((r) => r.id));
      setFixedOffline((prev) => (prev.size === 0 ? prev : new Set([...prev].filter((id) => !syncedIds.has(id)))));
      setReviewRows((prev) => prev.map((x) => rows.find((r) => r.id === x.id) ?? x));
      const forDate = rows.filter((r) => r.activity_date === p.date);
      if (forDate.length === 0) return;
      setActivities((prev) => {
        let next = prev;
        for (const row of forDate) {
          next = next.some((x) => x.id === row.id) ? next.map((x) => (x.id === row.id ? row : x)) : [row, ...next];
        }
        return next;
      });
    };
    window.addEventListener('bpwi-offline-activity-synced', onSynced);
    return () => window.removeEventListener('bpwi-offline-activity-synced', onSynced);
  }, [p.date]);

  const opBy = useMemo(() => new Map(p.operators.map((o) => [o.id, o])), [p.operators]);
  const shiftBy = useMemo(() => new Map(p.shifts.map((s) => [s.id, s])), [p.shifts]);
  const areaBy = useMemo(() => new Map(p.areas.map((a) => [a.id, a])), [p.areas]);
  const asgBy = useMemo(() => new Map(p.assignments.map((a) => [a.operator_id, a])), [p.assignments]);
  const prevAsgBy = useMemo(() => new Map(p.yesterdayAssignments.map((a) => [a.operator_id, a])), [p.yesterdayAssignments]);
  const sbBy = useMemo(() => new Map(p.standby.map((s) => [s.operator_id, s.standby_type])), [p.standby]);
  const actBy = useMemo(() => new Map(p.activityTypes.map((a) => [a.code, a])), [p.activityTypes]);

  const scheduleList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return p.operators
      .filter((op) => !q || op.full_name.toLowerCase().includes(q) || (op.position ?? '').toLowerCase().includes(q) || (op.default_station ?? '').toLowerCase().includes(q))
      .map((op, idx) => {
        const asg = asgBy.get(op.id);
        const shift = asg?.shift_type_id ? shiftBy.get(asg.shift_type_id) : undefined;
        const area = asg?.area_code_id ? areaBy.get(asg.area_code_id) : undefined;
        const prevAsg = prevAsgBy.get(op.id);
        const prevShift = prevAsg?.shift_type_id ? shiftBy.get(prevAsg.shift_type_id) : undefined;
        const prevArea = prevAsg?.area_code_id ? areaBy.get(prevAsg.area_code_id) : undefined;
        const standbyType = sbBy.get(op.id);
        const isRestDay = Boolean(area && (area.category === 'rest' || area.code.toUpperCase() === 'RD'));
        const isLeave = Boolean(area && area.category === 'leave' && area.code.toUpperCase() !== 'RD');
        const prevRestOrLeave = Boolean(prevArea && (prevArea.category === 'leave' || prevArea.category === 'rest' || prevArea.code.toUpperCase() === 'RD'));
        const isOnDuty = Boolean(shift && !shift.is_off && !isLeave && !isRestDay);
        const isNow = p.date === p.today && isShiftNow(isLeave || isRestDay ? undefined : shift, prevShift, prevRestOrLeave, nowMinutes);
        const tier = standbyType ? 0 : isNow ? 1 : isOnDuty ? 2 : 3;
        return { op, idx, shift, area, standbyType, isLeave, isRestDay, isOnDuty, isNow, tier };
      })
      .sort((a, b) => a.tier - b.tier || a.idx - b.idx);
  }, [areaBy, asgBy, nowMinutes, p.date, p.operators, p.today, prevAsgBy, sbBy, search, shiftBy]);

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
  // Flagged logs this user must fix, across the whole review window (not just today), oldest first.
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

    let errText = '';
    try {
      const sb = supabaseBrowser();
      let { error } = await sb.from('pm_tasks').update({ ...basePayload, completed_by_operator_ids: nextCompletedByIds }).eq('id', t.id);
      if (error && isMissingCompletedByColumnError(error)) {
        ({ error } = await sb.from('pm_tasks').update(basePayload).eq('id', t.id));
      }
      if (error) errText = error.message;
    } catch (err: unknown) {
      errText = err instanceof Error ? err.message : 'PM task update failed';
    }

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

  const kanbanColumns = [
    { ariaLabel: 'Delayed tasks', title: 'Delayed / Overdue', titleColor: 'var(--danger)', tone: 'danger' as const, items: delayedTasks, emptyText: 'No delayed tasks.' },
    { ariaLabel: 'Upcoming tasks', title: 'Today & Upcoming', titleColor: 'var(--accent)', tone: 'info' as const, items: upcomingTasks, emptyText: 'No upcoming tasks.' },
    { ariaLabel: 'Completed tasks', title: 'Completed', titleColor: 'var(--ok-fg)', tone: 'ok' as const, items: completedTasks, emptyText: 'No completed tasks in this window.' },
  ];

  const isStaleOfflineDate = !online && p.date !== liveToday;
  const effectiveLogDate = editingActivity ? editingActivity.activity_date : isStaleOfflineDate ? liveToday : p.date;
  const showFieldQuickBar = p.role === 'operator' || Boolean(p.operatorId);
  const myAsg = p.operatorId ? asgBy.get(p.operatorId) : undefined;
  const myShift = myAsg?.shift_type_id ? shiftBy.get(myAsg.shift_type_id) : undefined;
  const myArea = myAsg?.area_code_id ? areaBy.get(myAsg.area_code_id) : undefined;
  const myStandby = p.operatorId ? sbBy.get(p.operatorId) : undefined;
  const myIsOff = Boolean(
    !myShift ||
      myShift.is_off ||
      (myArea && (myArea.category === 'leave' || myArea.category === 'rest' || myArea.category === 'holiday')),
  );
  const myShiftLabel = myStandby
    ? `Standby: ${myStandby}`
    : !p.operatorId
      ? `Today (${formatShortDayDate(p.date)})`
      : myIsOff
        ? `${myArea?.code ?? (myShift?.is_off ? (formatShiftCode(myShift.code) || 'OFF') : 'Off Duty / Unscheduled')}`
        : `Shift: ${formatShiftCode(myShift?.code) || '—'}${myArea ? ` · ${myArea.code}` : ''}`;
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
  const myOpName = p.operatorId ? opBy.get(p.operatorId)?.full_name : null;
  const myGreeting = myOpName ? `Hi, ${myOpName.split(/\s+/)[0]}` : 'Today';

  return (
    <div className="tasks-shell stack-sm">
      <h1 className="sr-only">Tasks, Field Logs and Schedule</h1>

      {isStaleOfflineDate && (
        <AlertBanner tone="warn">
          Showing cached schedule from {formatShortDayDate(p.date)}. New logs will be dated {formatShortDayDate(liveToday)} (today); reconnect to refresh today&apos;s roster and PM tasks.
        </AlertBanner>
      )}

      <div className="card card-pad-sm row-between-wrap mobile-toolbar-compact" style={{ gap: 8 }}>
        <div className="row-wrap" style={{ gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>{myGreeting}</span>
          <Badge tone={myIsOff && !myStandby ? 'neutral' : 'info'} size="sm">{myShiftLabel}</Badge>
        </div>
        <div className="row-xs" style={{ gap: 6 }}>
          {p.syncStatus?.online && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={p.syncStatus.refreshing}
              aria-label="Refresh field data"
              title="Refresh field data"
              onClick={p.syncStatus.onRefresh}
            >
              {p.syncStatus.refreshing ? (
                '…'
              ) : (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="23 4 23 10 17 10" />
                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </svg>
              )}
            </button>
          )}
          {(p.canLogActivity || p.canLogSampleActivity) && p.orgId && (
            <button
              type="button"
              className={`btn btn-primary btn-sm font-bold${tab === 'tasks' && nextUpTask && taskFilter !== 'done' ? ' covered-by-next-task' : ''}`}
              onClick={() => { setLinkedPmForLog(null); setLoggerOpen(true); }}
            >
              {p.canLogActivity ? (
                <>+ Log<span className="desktop-only"> Activity</span></>
              ) : (
                <>+ Log<span className="desktop-only"> Sample</span></>
              )}
            </button>
          )}
        </div>
      </div>

      {tab === 'tasks' && nextUpTask && taskFilter !== 'done' && (
        <div className="mobile-only-block">
          <div className={`card field-next-task-card is-hero${nextUpTask.scheduled_date < p.today ? ' is-overdue' : ''}`}>
            <div className="row-between">
              <span className="section-eyebrow">Next task</span>
              <Badge size="sm" tone={nextUpTask.scheduled_date < p.today ? 'danger' : 'info'}>
                {nextUpTask.scheduled_date < p.today ? 'Overdue' : formatShortDayDate(nextUpTask.scheduled_date)}
              </Badge>
            </div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{nextUpTask.title}</div>
            {(nextUpTask.locations.length > 0 || nextUpTask.asset) && (
              <div className="field-next-task-meta">
                {[nextUpTask.locations.join(', '), nextUpTask.asset].filter(Boolean).join(' · ')}
              </div>
            )}
            {(p.canLogActivity || p.canLogSampleActivity) && p.orgId ? (
              <button
                type="button"
                className="btn btn-hero-light field-thumb-cta"
                onClick={() => {
                  setLinkedPmForLog({
                    id: nextUpTask.id,
                    title: nextUpTask.title,
                    activity_type: nextUpTask.activity_type,
                    locations: nextUpTask.locations,
                    asset: nextUpTask.asset,
                    assigned_operator_ids: nextUpTask.assigned_operator_ids,
                  });
                  setLoggerOpen(true);
                }}
              >
                Log Activity for Next Task
              </button>
            ) : p.canClosePm ? (
              <button
                type="button"
                className="btn btn-hero-light field-thumb-cta"
                onClick={() => setCompleteModal({ task: nextUpTask, mode: 'complete' })}
              >
                Complete Next Task
              </button>
            ) : null}
          </div>
        </div>
      )}

      {p.syncStatus && (
        <div className="field-summary-status-line" title={`Last updated: ${formatShortDayDate(p.syncStatus.snapshotDate)} · ${p.syncStatus.savedLabel}`}>
          <Badge tone={p.syncStatus.online ? 'ok' : 'warn'} size="sm">
            {p.syncStatus.online ? 'Synced' : 'Offline Snapshot'}
          </Badge>
          <span className="tabular-nums font-bold">
            {myOpenCount} open · {myLogsCount} logged
          </span>
          {p.paviaTodayReadingLogged === false && (p.canLogActivity || p.canVerifyActivity) && (
            <>
              <span aria-hidden="true">·</span>
              <Link href="/pavia-plant" className="field-summary-status-link">
                Pavia meters due
              </Link>
            </>
          )}
          {(!p.syncStatus.online || p.syncStatus.syncError) ? (
            <span>
              · Last updated: <b>{formatShortDayDate(p.syncStatus.snapshotDate)}</b> · <b>{p.syncStatus.savedLabel}</b>
              {p.syncStatus.syncError ? <span style={{ color: 'var(--danger)' }}> · {p.syncStatus.syncError}</span> : null}
            </span>
          ) : (
            <span className="sr-only">
              Last updated: {formatShortDayDate(p.syncStatus.snapshotDate)} · {p.syncStatus.savedLabel}
            </span>
          )}
        </div>
      )}
      {!p.syncStatus && (
        <div className="field-summary-status-line">
          <span className="tabular-nums font-bold">{myOpenCount} open · {myLogsCount} logged</span>
          {p.paviaTodayReadingLogged === false && (p.canLogActivity || p.canVerifyActivity) && (
            <>
              <span aria-hidden="true">·</span>
              <Link href="/pavia-plant" className="field-summary-status-link">
                Pavia meters due
              </Link>
            </>
          )}
        </div>
      )}

      <div className="card card-pad-sm stack-xs mobile-toolbar-compact">
        <div className="row-between" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <SegmentedTabs
            ariaLabel="Tasks and field views"
            className="mobile-full-tabs flex-1"
            size="sm"
            value={tab}
            onChange={setTab}
            items={[
              { id: 'tasks', label: `Tasks (${delayedTasks.length + upcomingTasks.length})` },
              { id: 'activities', label: `Logs (${scopedActivities.length})` },
              { id: 'schedule', label: 'On Duty' },
            ]}
          />
          <button
            type="button"
            className="btn btn-sm mobile-only-block"
            aria-label={showFieldTools ? 'Hide search and quick links' : 'Search and quick links'}
            title={showFieldTools ? 'Hide search and quick links' : 'Search & Links'}
            aria-expanded={showFieldTools || Boolean(search)}
            style={{ minWidth: 44, padding: '0 10px', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            onClick={() => setShowFieldTools((v) => !v)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </button>
        </div>

        <div className={`field-tools-collapsible stack-xs${showFieldTools || search ? ' is-open' : ''}`}>
          {showFieldQuickBar && (
            <div className="field-quick-links">
              <Link href="/reports?tab=my" className="field-quick-pill">My Report</Link>
              <Link href="/activities?tab=job-orders" className="field-quick-pill">Job Orders</Link>
              <Link href="/activities?tab=handovers" className="field-quick-pill">Handover</Link>
            </div>
          )}
          <div className="row-wrap" style={{ gap: 6 }}>
            <input
              type="search"
              className="input"
              aria-label="Search tasks, logs, or operators"
              placeholder="Search site, activity, employee…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: '1 1 160px', minWidth: 0, maxWidth: 280 }}
            />
            {(tab === 'tasks' || (tab === 'activities' && p.canVerifyActivity)) && (
              <select
                className="input"
                aria-label="Filter by employee"
                title={tab === 'tasks' ? 'All employees (incl. substitute coverage)' : 'All employees'}
                value={selectedOp}
                onChange={(e) => setSelectedOp(e.target.value)}
                style={{ flex: '1 1 150px', minWidth: 0, maxWidth: 260 }}
              >
                <option value="">All employees</option>
                {p.operators.map((o) => (
                  <option key={o.id} value={o.id}>{o.full_name}{o.id === p.operatorId ? ' (Me)' : ''}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {msg && <AlertBanner tone="danger">{msg}</AlertBanner>}

      <MobileFlaggedBanner
        flagged={myFlagged}
        profiles={p.profiles}
        currentDate={p.date}
        onFix={(act) => {
          setLinkedPmForLog(null);
          setEditingActivity(act);
          setLoggerOpen(true);
        }}
      />

      {tab === 'tasks' && (
        <>
          <div className="row-wrap desktop-only text-xs font-bold tabular-nums">
            <Badge tone={delayedTasks.length > 0 ? 'danger' : 'neutral'} size="sm">{delayedTasks.length} Delayed</Badge>
            <Badge tone={dueTodayCount > 0 ? 'info' : 'neutral'} size="sm">{dueTodayCount} Today</Badge>
            <Badge tone="neutral" size="sm">{upcomingTasks.length} Upcoming</Badge>
            <Badge tone="ok" size="sm">{completedTasks.length} Done</Badge>
          </div>

          {!p.canClosePm && (
            <div className="card card-pad-xs text-secondary-sm">
              {p.role === 'manager'
                ? 'Department heads can close tasks only while an admin has opened an edit window for them.'
                : <>Your role is <b>{p.role}</b> (read-only). Ask an admin to set your role to <b>operator</b> or <b>scheduler</b> to close tasks.</>}
            </div>
          )}

          {p.role === 'operator' && !p.operatorId && (
            <AlertBanner tone="warn">
              Your user account is not linked to an operator profile yet. Ask an admin to link your account under Operators &amp; Setup to close PM tasks.
            </AlertBanner>
          )}

          <div className="kanban-board desktop-only-kanban">
            {kanbanColumns.map((col) => (
              <section key={col.ariaLabel} className="kanban-col" aria-label={col.ariaLabel}>
                <div className="row-between" style={{ padding: '4px 6px' }}>
                  <strong style={{ fontSize: 14, color: col.titleColor }}>{col.title}</strong>
                  <Badge tone={col.tone} size="sm">{col.items.length}</Badge>
                </div>
                {col.items.length === 0 ? <div className="card card-pad-lg text-center text-secondary-sm">{col.emptyText}</div> : col.items.map(renderTaskCard)}
              </section>
            ))}
          </div>

          <div className="mobile-only-block stack-sm">
            <SegmentedTabs
              ariaLabel="Filter PM tasks"
              className="task-filter-pills"
              fullWidth
              size="sm"
              value={taskFilter}
              onChange={setTaskFilter}
              items={[
                { id: 'open', label: 'Open' },
                { id: 'done', label: 'Completed' },
                { id: 'all', label: 'All' },
              ]}
            />
            {remainingMobileTasks.length === 0 ? (
              <div className="card card-pad-lg text-center text-secondary-sm">
                {nextUpTask && taskFilter !== 'done'
                  ? 'No other open PM tasks in this list.'
                  : 'No PM tasks match the selected filter.'}
              </div>
            ) : (
              remainingMobileTasks.map(renderTaskCard)
            )}
          </div>
        </>
      )}

      {(tab === 'activities' || tab === 'schedule') && (
        <MobileActivitiesAndSchedule
          tab={tab} date={p.date} today={p.today} role={p.role} userId={p.userId}
          canLogActivity={p.canLogActivity} canLogSampleActivity={p.canLogSampleActivity}
          scopedActivities={scopedActivities} scheduleList={scheduleList} opBy={opBy} areaBy={areaBy} profiles={p.profiles}
          onEditActivity={(act) => { setLinkedPmForLog(null); setEditingActivity(act); setLoggerOpen(true); }}
          onActivityDeleted={(actId) => setActivities((prev) => prev.filter((x) => x.id !== actId))}
          onNavigateDate={(nextDate) => router.push(`/field?d=${nextDate}`)} onError={setMsg}
        />
      )}

      {undoToast && (
        <div
          role="status"
          aria-live="polite"
          className="row-md undo-toast undo-toast-surface"
        >
          <span><b>{undoToast.task.title}</b> marked done</span>
          <button
            type="button"
            className="btn btn-sm font-bold"
            onClick={() => void toggleTaskStatus(undoToast.task, undoToast.prevStatus, { completedAt: undoToast.prevCompletedAt, completedByIds: undoToast.prevCompletedByIds, remarks: undoToast.prevRemarks, showUndo: false })}
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setUndoToast(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 15,
              lineHeight: 1,
              minWidth: 36,
              minHeight: 36,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            ✕
          </button>
        </div>
      )}

      {(p.canLogActivity || p.canLogSampleActivity) && p.orgId && loggerOpen && (
        <ActivityLoggerModal
          open={loggerOpen} sampleOnly={!p.canLogActivity} canLogSample={Boolean(p.canLogSampleActivity)}
          onClose={() => { setLoggerOpen(false); setLinkedPmForLog(null); setEditingActivity(null); }}
          onQueuedOffline={async (
            payload: Record<string, unknown>,
            opts?: { editingId?: string | null; expectedUpdatedAt?: string | null },
          ) => {
            await enqueueOfflineActivity(payload, p.userId, opts);
          }}
          onSaved={(act, opts) => {
            if (!opts?.offline) {
              // Only the day on screen belongs in the day list; other-day edits (from the flagged banner) go to the queue.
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
            if (linkedPmForLog && !act.is_sample && !opts?.offline && !opts?.pmUpdateFailed) {
              const performedByIds = opts?.completedByIds ?? buildPmActualPerformerIds(act.lead_operator_id, act.crew_operator_ids);
              setTasks((prev) =>
                prev.map((x) =>
                  x.id === linkedPmForLog.id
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
