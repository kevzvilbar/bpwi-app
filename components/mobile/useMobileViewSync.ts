'use client';

import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { subscribeVisibilityAwareChannel } from '@/lib/supabase/realtime';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import type { MobileArea, MobileOp, MobileShift } from '@/components/MobileActivitiesAndSchedule';
import type { MobileActType, MobileTask } from '@/components/MobileTaskCard';
import type { DailyActivityRow } from '@/lib/activity-types';
import { inReviewWindow } from '@/lib/activity-review-queue';
import { manilaToday } from '@/lib/date';
import { saveFieldReferenceSnapshot } from '@/lib/offline-queue';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';

export type MobileAssignment = { operator_id: string; shift_type_id: string | null; area_code_id: string | null };
export type MobileStandby = { operator_id: string; standby_type: string };

function toMinutes(t: string | null) {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

export function isShiftNow(
  todayShift: MobileShift | undefined,
  prevShift: MobileShift | undefined,
  prevIsLeave: boolean,
  nowMinutes: number,
) {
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

export function manilaClockMinutes() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  return (h % 24) * 60 + m;
}

export function toMobileTask(rec: Partial<MobileTask> & { id: string }): MobileTask {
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

export function buildMobileScheduleList(params: {
  operators: MobileOp[];
  search: string;
  date: string;
  today: string;
  nowMinutes: number;
  asgBy: Map<string, MobileAssignment>;
  prevAsgBy: Map<string, MobileAssignment>;
  shiftBy: Map<string, MobileShift>;
  areaBy: Map<string, MobileArea>;
  sbBy: Map<string, string>;
}) {
  const q = params.search.trim().toLowerCase();
  return params.operators
    .filter(
      (op) =>
        !q ||
        op.full_name.toLowerCase().includes(q) ||
        (op.position ?? '').toLowerCase().includes(q) ||
        (op.default_station ?? '').toLowerCase().includes(q),
    )
    .map((op, idx) => {
      const asg = params.asgBy.get(op.id);
      const shift = asg?.shift_type_id ? params.shiftBy.get(asg.shift_type_id) : undefined;
      const area = asg?.area_code_id ? params.areaBy.get(asg.area_code_id) : undefined;
      const prevAsg = params.prevAsgBy.get(op.id);
      const prevShift = prevAsg?.shift_type_id ? params.shiftBy.get(prevAsg.shift_type_id) : undefined;
      const prevArea = prevAsg?.area_code_id ? params.areaBy.get(prevAsg.area_code_id) : undefined;
      const standbyType = params.sbBy.get(op.id);
      const isRestDay = Boolean(area && (area.category === 'rest' || area.code.toUpperCase() === 'RD'));
      const isLeave = Boolean(area && area.category === 'leave' && area.code.toUpperCase() !== 'RD');
      const prevRestOrLeave = Boolean(
        prevArea && (prevArea.category === 'leave' || prevArea.category === 'rest' || prevArea.code.toUpperCase() === 'RD'),
      );
      const isOnDuty = Boolean(shift && !shift.is_off && !isLeave && !isRestDay);
      const isNow =
        params.date === params.today &&
        isShiftNow(isLeave || isRestDay ? undefined : shift, prevShift, prevRestOrLeave, params.nowMinutes);
      const tier = standbyType ? 0 : isNow ? 1 : isOnDuty ? 2 : 3;
      return { op, idx, shift, area, standbyType, isLeave, isRestDay, isOnDuty, isNow, tier };
    })
    .sort((a, b) => a.tier - b.tier || a.idx - b.idx);
}

export function computeMyShiftSummary(params: {
  operatorId: string | null;
  date: string;
  asgBy: Map<string, MobileAssignment>;
  shiftBy: Map<string, MobileShift>;
  areaBy: Map<string, MobileArea>;
  sbBy: Map<string, string>;
  opBy: Map<string, MobileOp>;
  formatShortDayDate: (d: string) => string;
  formatShiftCode: (code?: string | null) => string;
}) {
  const myAsg = params.operatorId ? params.asgBy.get(params.operatorId) : undefined;
  const myShift = myAsg?.shift_type_id ? params.shiftBy.get(myAsg.shift_type_id) : undefined;
  const myArea = myAsg?.area_code_id ? params.areaBy.get(myAsg.area_code_id) : undefined;
  const myStandby = params.operatorId ? params.sbBy.get(params.operatorId) : undefined;
  const myIsOff = Boolean(
    !myShift ||
      myShift.is_off ||
      (myArea && (myArea.category === 'leave' || myArea.category === 'rest' || myArea.category === 'holiday')),
  );
  const myShiftLabel = myStandby
    ? `Standby: ${myStandby}`
    : !params.operatorId
      ? `Today (${params.formatShortDayDate(params.date)})`
      : myIsOff
        ? `${myArea?.code ?? (myShift?.is_off ? (params.formatShiftCode(myShift.code) || 'OFF') : 'Off Duty / Unscheduled')}`
        : `Shift: ${params.formatShiftCode(myShift?.code) || '—'}${myArea ? ` · ${myArea.code}` : ''}`;
  const myOpName = params.operatorId ? params.opBy.get(params.operatorId)?.full_name : null;
  const myGreeting = myOpName ? `Hi, ${myOpName.split(/\s+/)[0]}` : 'Today';
  return { myStandby, myIsOff, myShiftLabel, myGreeting };
}

export interface UseMobileViewSyncParams {
  date: string;
  today: string;
  orgId?: string;
  userId?: string;
  role: string;
  operatorId: string | null;
  canClosePm: boolean;
  canLogActivity?: boolean;
  canLogSampleActivity?: boolean;
  canVerifyActivity?: boolean;
  operators: MobileOp[];
  shifts: MobileShift[];
  areas: MobileArea[];
  assignments: MobileAssignment[];
  yesterdayAssignments: MobileAssignment[];
  standby: MobileStandby[];
  tasks: MobileTask[];
  activityTypes: MobileActType[];
  activities: DailyActivityRow[];
  reviewRows: DailyActivityRow[];
  pmLocations: PmLocationRow[];
  gensets?: GensetRow[];
  canManagePmLocations?: boolean;
  disableSnapshotSave?: boolean;
  error: string;
  online: boolean;
  onRefreshRoute: () => void;
  setTasks: Dispatch<SetStateAction<MobileTask[]>>;
  setActivities: Dispatch<SetStateAction<DailyActivityRow[]>>;
  setReviewRows: Dispatch<SetStateAction<DailyActivityRow[]>>;
  setFixedOffline: Dispatch<SetStateAction<ReadonlySet<string>>>;
  setMySignature: Dispatch<SetStateAction<string | null>>;
  setNowMinutes: Dispatch<SetStateAction<number>>;
  setLiveToday: Dispatch<SetStateAction<string>>;
  setOnline: Dispatch<SetStateAction<boolean>>;
}

export function useMobileViewSync(p: UseMobileViewSyncParams) {
  const {
    date,
    today,
    onRefreshRoute,
    setTasks,
    setActivities,
    setReviewRows,
    setFixedOffline,
    setMySignature,
    setNowMinutes,
    setLiveToday,
    setOnline,
  } = p;

  useEffect(() => {
    const onSigUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ signatureData?: string | null }>).detail;
      setMySignature(detail?.signatureData ?? null);
    };
    window.addEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
    return () => window.removeEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
  }, [setMySignature]);

  useEffect(() => {
    return subscribeVisibilityAwareChannel({
      sb: supabaseBrowser(),
      channelName: 'pm-mobile-tasks',
      onReconnect: onRefreshRoute,
      listeners: [
        {
          table: 'pm_tasks',
          onEvent: (payload) => {
            const rec = (payload.eventType === 'DELETE' ? payload.old : payload.new) as Partial<MobileTask> & {
              id?: string;
            };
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
            const raw: unknown = payload.eventType === 'DELETE' ? payload.old : payload.new;
            const rec = raw as DailyActivityRow | null;
            if (!rec?.id) return;
            if (payload.eventType === 'DELETE') {
              setActivities((prev) => prev.filter((x) => x.id !== rec.id));
              setReviewRows((prev) => prev.filter((x) => x.id !== rec.id));
              return;
            }
            if (rec.activity_date !== date) {
              if (inReviewWindow(rec.activity_date, today)) {
                setReviewRows((prev) =>
                  prev.some((x) => x.id === rec.id) ? prev.map((x) => (x.id === rec.id ? rec : x)) : [...prev, rec],
                );
              }
              return;
            }
            setActivities((prev) =>
              prev.some((x) => x.id === rec.id) ? prev.map((x) => (x.id === rec.id ? rec : x)) : [rec, ...prev],
            );
          },
        },
      ],
    });
  }, [date, today, onRefreshRoute, setTasks, setActivities, setReviewRows]);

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
  }, [setNowMinutes, setLiveToday, setOnline]);

  useEffect(() => {
    if (p.disableSnapshotSave) return;
    if (!p.userId || !p.orgId || p.error || !p.online) return;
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
      tasks: p.tasks,
      activityTypes: p.activityTypes,
      recentActivities: p.activities,
      reviewQueue: p.reviewRows,
      pmLocations: p.pmLocations,
      gensets: p.gensets,
      canManagePmLocations: Boolean(p.canManagePmLocations),
    });
  }, [
    p.disableSnapshotSave, p.userId, p.orgId, p.error, p.online, p.role, p.operatorId,
    p.canClosePm, p.canLogActivity, p.canLogSampleActivity, p.canVerifyActivity,
    p.date, p.operators, p.shifts, p.areas, p.assignments, p.yesterdayAssignments,
    p.standby, p.tasks, p.activityTypes, p.activities, p.reviewRows, p.pmLocations, p.gensets, p.canManagePmLocations,
  ]);

  useEffect(() => {
    const onSynced = (ev: Event) => {
      const rows = (ev as CustomEvent<{ rows?: DailyActivityRow[] }>).detail?.rows;
      if (!Array.isArray(rows) || rows.length === 0) return;
      const syncedIds = new Set(rows.map((r) => r.id));
      setFixedOffline((prev) => (prev.size === 0 ? prev : new Set([...prev].filter((id) => !syncedIds.has(id)))));
      setReviewRows((prev) => prev.map((x) => rows.find((r) => r.id === x.id) ?? x));
      const forDate = rows.filter((r) => r.activity_date === date);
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
  }, [date, setActivities, setFixedOffline, setReviewRows]);
}
