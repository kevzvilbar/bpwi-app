'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import {
  fetchKpiDashboardData,
  type KpiActRow as KpiAct,
  type KpiAsgRow as KpiAsg,
  type KpiGensetActRow as KpiGensetAct,
  type KpiJoRow as KpiJo,
  type KpiPmRow as KpiPm,
} from '@/lib/reporting-queries-api';
import { formatGensetTag, type GensetRow } from '@/lib/gensets';
import { computeOperatorPmKpis } from '@/lib/pm-credit';
import {
  ACTIVITY_BY_ID,
  ACTIVITY_CATEGORIES,
  ACTIVITY_CATEGORY_LABELS,
  type ActivityCategory,
} from '@/lib/activity-types';
import {
  evaluateGensetHealth,
  formatGensetRunModeShort,
  hasGensetChecklistDetails,
  hydrateGensetMonitoringDetails,
  type GensetStandbyVerdict,
} from '@/lib/genset-monitoring';
import { manilaNowMinutes, manilaToday } from '@/lib/date';
import {
  buildKpiAccomplishmentMatrix,
  type ComplianceReportInput,
  type ComplianceUserLinkInput,
  type OperatorComplianceStats,
} from '@/lib/accomplishment-compliance';

export type KpiOp = { id: string; full_name: string; position: string | null };
export type KpiArea = { id: string; code: string; name: string | null; category: string };
export type KpiShift = {
  id: string;
  code: string;
  description?: string | null;
  duration_hours: number;
  is_off: boolean;
  start_time?: string | null;
  end_time?: string | null;
};

type KpiDataset = {
  fetchedDays: 7 | 30 | 90;
  acts: KpiAct[];
  gensetActs: KpiGensetAct[];
  gensets: GensetRow[];
  assignments: KpiAsg[];
  pmTasks: KpiPm[];
  jobOrders: KpiJo[];
  reports: ComplianceReportInput[];
};

export interface KpiOperatorRow {
  op: KpiOp;
  dutyDays: number;
  dutyHours: number;
  actCount: number;
  verifiedActs: number;
  donePms: number;
  assignedPms: number;
  plannedDonePms: number;
  substituteDonePms: number;
  missedAssignedPms: number;
  pmCompliance: number | null;
  doneJos: number;
  assignedJos: number;
  avgTatHours: number | null;
  onTimePct: number | null;
  totalOutput: number;
  compliance: OperatorComplianceStats;
}

export interface KpiSummary {
  totalActs: number;
  verified: number;
  verifiedRate: number;
  pmsDone: number;
  pmsTotal: number;
  josDone: number;
  avgJoTat: number | null;
  joSlaCompliancePct: number | null;
}

export interface KpiBreakdownItem {
  key: string;
  label: string;
  count: number;
  pct: number;
}

export interface KpiGensetLogRow {
  id: string;
  date: string;
  station: string;
  site: string;
  gensetId: string | null;
  gensetTag: string | null;
  initialFuel: string | number | null;
  refilledLiters: string | number | null;
  finalFuel: string | number | null;
  runningHours: string | number | null;
  cause: string;
  runSummary: string | null;
  oilLevel: string | null;
  standbyVerdict: GensetStandbyVerdict | null;
  standbyLabel: string | null;
  findingsText: string;
}

export interface KpiGensetHealthCounts {
  ready: number;
  attention: number;
  critical: number;
  totalChecklist: number;
}

function subtractDays(ymd: string, n: number) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

function computeJoSlaStats(doneJos: KpiJo[]): { avgTatHours: number | null; onTimePct: number | null } {
  if (doneJos.length === 0) return { avgTatHours: null, onTimePct: null };
  let sumHrs = 0;
  let tatCount = 0;
  let onTimeCount = 0;
  let deadlineChecked = 0;
  for (const j of doneJos) {
    if (j.created_at && j.completed_at) {
      const hrs = (new Date(j.completed_at).getTime() - new Date(j.created_at).getTime()) / (1000 * 60 * 60);
      if (Number.isFinite(hrs) && hrs >= 0) {
        sumHrs += hrs;
        tatCount += 1;
      }
    }
    if (j.deadline && j.completed_at) {
      deadlineChecked += 1;
      if (new Date(j.completed_at).getTime() <= new Date(j.deadline).getTime()) onTimeCount += 1;
    }
  }
  return {
    avgTatHours: tatCount > 0 ? Math.round((sumHrs / tatCount) * 10) / 10 : null,
    onTimePct: deadlineChecked > 0 ? Math.round((onTimeCount / deadlineChecked) * 100) : null,
  };
}

/** Loads, caches, and aggregates 7/30/90-day operational KPI scorecards and genset PMS telemetry. */
export function useActivitiesKpiData(params: {
  anchorDate: string;
  today?: string;
  nowManilaMinutes?: number;
  periodDays: 7 | 30 | 90;
  operators: KpiOp[];
  userLinks?: ComplianceUserLinkInput[];
  areas: KpiArea[];
  shifts: KpiShift[];
}) {
  const { anchorDate, today, nowManilaMinutes, periodDays, operators, userLinks, areas, shifts } = params;
  const [dataset, setDataset] = useState<KpiDataset | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errMsg, setErrMsg] = useState<string>('');
  const cacheRef = useRef<{ anchorDate: string; dataset: KpiDataset } | null>(null);

  const startDate = useMemo(() => subtractDays(anchorDate, periodDays - 1), [anchorDate, periodDays]);

  useEffect(() => {
    const cached = cacheRef.current;
    if (cached && cached.anchorDate === anchorDate && periodDays <= cached.dataset.fetchedDays) {
      setDataset(cached.dataset);
      setLoading(false);
      setErrMsg('');
      return;
    }

    let active = true;
    const loadKpis = async () => {
      setLoading(true);
      setErrMsg('');
      const fetchStart = subtractDays(anchorDate, periodDays - 1);
      const res = await fetchKpiDashboardData(supabaseBrowser, fetchStart, anchorDate);
      if (!active) return;

      if (res.error) {
        setErrMsg(res.error);
        setLoading(false);
        return;
      }

      const nextData: KpiDataset = {
        fetchedDays: periodDays,
        acts: res.acts,
        gensetActs: res.gensetActs,
        gensets: res.gensets,
        assignments: res.assignments,
        pmTasks: res.pmTasks,
        jobOrders: res.jobOrders,
        reports: res.reports,
      };
      cacheRef.current = { anchorDate, dataset: nextData };
      setDataset(nextData);
      setLoading(false);
    };

    void loadKpis();
    return () => {
      active = false;
    };
  }, [anchorDate, periodDays]);

  const shiftBy = useMemo(() => new Map(shifts.map((s) => [s.id, s])), [shifts]);
  const areaBy = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);
  const nonWorkingAreaIds = useMemo(
    () => new Set(areas.filter((a) => a.category === 'leave' || a.category === 'rest' || a.category === 'holiday').map((a) => a.id)),
    [areas],
  );

  const periodActs = useMemo(
    () => (dataset?.acts ?? []).filter((a) => a.activity_date >= startDate && a.activity_date <= anchorDate),
    [dataset, startDate, anchorDate],
  );
  const periodPms = useMemo(
    () => (dataset?.pmTasks ?? []).filter((t) => t.scheduled_date >= startDate && t.scheduled_date <= anchorDate),
    [dataset, startDate, anchorDate],
  );
  const periodJos = useMemo(
    () =>
      (dataset?.jobOrders ?? []).filter((j) => {
        const d = (j.completed_at ?? j.created_at).slice(0, 10);
        return d >= startDate && d <= anchorDate;
      }),
    [dataset, startDate, anchorDate],
  );
  const periodAsgs = useMemo(
    () => (dataset?.assignments ?? []).filter((a) => a.schedule_date >= startDate && a.schedule_date <= anchorDate),
    [dataset, startDate, anchorDate],
  );

  const accomplishmentMatrix = useMemo(
    () =>
      buildKpiAccomplishmentMatrix({
        startDate,
        anchorDate,
        matrixDays: 7,
        nowManilaDate: today ?? manilaToday(),
        nowManilaMinutes: nowManilaMinutes ?? manilaNowMinutes(),
        operators,
        userLinks: userLinks ?? [],
        shifts,
        assignments: dataset?.assignments ?? [],
        activities: dataset?.acts ?? [],
        reports: dataset?.reports ?? [],
        nonWorkingAreaIds,
      }),
    [startDate, anchorDate, today, nowManilaMinutes, operators, userLinks, shifts, dataset?.assignments, dataset?.acts, dataset?.reports, nonWorkingAreaIds],
  );

  const operatorRows = useMemo<KpiOperatorRow[]>(() => {
    const emptyCompliance: OperatorComplianceStats = {
      loggedDays: 0,
      submittedDays: 0,
      checkedDays: 0,
      pendingReviewDays: 0,
      returnedDays: 0,
      draftDays: 0,
      missingOverdueDays: 0,
      compliancePct: null,
      latestPendingReportId: null,
      latestReturnedReportId: null,
      latestCheckedReportId: null,
    };
    const rows = operators.map((op) => {
      let dutyDays = 0;
      let dutyHours = 0;
      for (const a of periodAsgs) {
        if (a.operator_id !== op.id) continue;
        const s = a.shift_type_id ? shiftBy.get(a.shift_type_id) : undefined;
        const isLeaveOrRest = Boolean(a.area_code_id && nonWorkingAreaIds.has(a.area_code_id));
        if (s && !s.is_off && !isLeaveOrRest) {
          dutyDays += 1;
          dutyHours += Number(s.duration_hours ?? 0);
        }
      }

      const opActs = periodActs.filter(
        (act) => act.lead_operator_id === op.id || (act.crew_operator_ids ?? []).includes(op.id),
      );
      const verifiedActs = opActs.filter((a) => a.status === 'verified').length;
      const pmStats = computeOperatorPmKpis(op.id, periodPms);
      const opJos = periodJos.filter((j) => (j.assigned_operator_ids ?? []).includes(op.id));
      const doneJos = opJos.filter((j) => j.status === 'completed');
      const { avgTatHours, onTimePct } = computeJoSlaStats(doneJos);

      return {
        op,
        dutyDays,
        dutyHours,
        actCount: opActs.length,
        verifiedActs,
        donePms: pmStats.doneCount,
        assignedPms: pmStats.assignedCount,
        plannedDonePms: pmStats.plannedDoneCount,
        substituteDonePms: pmStats.substituteDoneCount,
        missedAssignedPms: pmStats.missedAssignedCount,
        pmCompliance: pmStats.compliancePct,
        doneJos: doneJos.length,
        assignedJos: opJos.length,
        avgTatHours,
        onTimePct,
        totalOutput: opActs.length + pmStats.doneCount + doneJos.length,
        compliance: accomplishmentMatrix.statsByOperatorId.get(op.id) ?? emptyCompliance,
      };
    });

    rows.sort((a, b) => b.totalOutput - a.totalOutput || b.dutyDays - a.dutyDays || a.op.full_name.localeCompare(b.op.full_name));
    return rows;
  }, [operators, periodAsgs, periodActs, periodPms, periodJos, shiftBy, nonWorkingAreaIds, accomplishmentMatrix]);

  const summary = useMemo<KpiSummary>(() => {
    const totalActs = periodActs.length;
    const verified = periodActs.filter((a) => a.status === 'verified').length;
    const verifiedRate = totalActs > 0 ? Math.round((verified / totalActs) * 100) : 0;
    const pmsDone = periodPms.filter((t) => t.status === 'done').length;
    const josDone = periodJos.filter((j) => j.status === 'completed');
    const { avgTatHours: avgJoTat, onTimePct: joSlaCompliancePct } = computeJoSlaStats(josDone);
    return { totalActs, verified, verifiedRate, pmsDone, pmsTotal: periodPms.length, josDone: josDone.length, avgJoTat, joSlaCompliancePct };
  }, [periodActs, periodPms, periodJos]);

  const categoryCounts = useMemo<KpiBreakdownItem[]>(() => {
    const counts: Record<ActivityCategory, number> = { plant: 0, network: 0, metering: 0, grounds: 0 };
    for (const a of periodActs) {
      const cat = ACTIVITY_BY_ID[a.activity_type]?.category ?? 'grounds';
      counts[cat] += 1;
    }
    const maxCount = Math.max(1, ...Object.values(counts));
    return ACTIVITY_CATEGORIES.map((cat) => ({
      key: cat,
      label: ACTIVITY_CATEGORY_LABELS[cat],
      count: counts[cat],
      pct: Math.round((counts[cat] / maxCount) * 100),
    }));
  }, [periodActs]);

  const stationCounts = useMemo<KpiBreakdownItem[]>(() => {
    const map = new Map<string, number>();
    for (const a of periodActs) {
      const label = a.area_code_id ? (areaBy.get(a.area_code_id)?.code ?? 'Station') : 'Unassigned';
      map.set(label, (map.get(label) ?? 0) + 1);
    }
    const list = Array.from(map.entries()).map(([code, count]) => ({ code, count }));
    list.sort((a, b) => b.count - a.count);
    const maxCount = Math.max(1, ...list.map((x) => x.count));
    return list.slice(0, 8).map((x) => ({ key: x.code, label: x.code, count: x.count, pct: Math.round((x.count / maxCount) * 100) }));
  }, [periodActs, areaBy]);

  const gensetById = useMemo(
    () => new Map((dataset?.gensets ?? []).map((g) => [g.id, g])),
    [dataset],
  );

  const gensetLogs = useMemo<KpiGensetLogRow[]>(() => {
    const prim = (v: unknown): string | number | null => (typeof v === 'string' || typeof v === 'number' ? v : null);
    return (dataset?.gensetActs ?? [])
      .filter((a) => a.activity_date >= startDate && a.activity_date <= anchorDate)
      .slice(0, 50)
      .map((a) => {
        const d = a.details ?? {};
        const isRefill = a.activity_type === 'genset_fuel_refill';
        const gState = !isRefill && hasGensetChecklistDetails(d) ? hydrateGensetMonitoringDetails(d) : null;
        const health = gState ? evaluateGensetHealth(gState) : null;
        const gensetObj = a.genset_id ? gensetById.get(a.genset_id) : undefined;
        const runSummary = gState
          ? gState.runMode === 'skipped_ran_outage'
            ? 'Insp. only'
            : gState.runDurationMin
              ? `${gState.runDurationMin}m`
              : formatGensetRunModeShort(gState.runMode)
          : null;
        const standbyLabel =
          health?.verdict === 'READY'
            ? 'Ready'
            : health?.verdict === 'NEEDS_ATTENTION'
              ? 'Attention'
              : health?.verdict === 'CRITICAL'
                ? 'Critical'
                : null;
        return {
          id: a.id,
          date: a.activity_date,
          station: a.area_code_id ? (areaBy.get(a.area_code_id)?.code ?? '—') : '—',
          site: a.site_or_well ?? 'Main Genset',
          gensetId: a.genset_id ?? null,
          gensetTag: gensetObj ? formatGensetTag(gensetObj) : null,
          initialFuel: isRefill ? prim(d.fuelBefore) : d.gensetInitialFuel == null ? null : String(d.gensetInitialFuel) + ' ' + String(d.gensetFuelUnit ?? ''),
          refilledLiters: isRefill ? prim(d.litersAdded) : null,
          finalFuel: isRefill ? prim(d.fuelAfter) : d.gensetFinalFuel == null ? null : String(d.gensetFinalFuel) + ' ' + String(d.gensetFuelUnit ?? ''),
          runningHours: isRefill ? prim(d.hourMeterReading) : prim(d.runningHours),
          cause: isRefill
            ? `Refill (${typeof d.fuelSource === 'string' && d.fuelSource ? d.fuelSource : 'Fuel'})`
            : gState
              ? `${gState.unitFuelType} · ${formatGensetRunModeShort(gState.runMode)}`
              : typeof d.gensetCause === 'string'
                ? d.gensetCause
                : 'Routine',
          runSummary,
          oilLevel: gState ? gState.oilLevel : null,
          standbyVerdict: (health?.verdict ?? null) as GensetStandbyVerdict | null,
          standbyLabel,
          findingsText: health?.findings.join(', ') ?? '',
        };
      });
  }, [dataset, startDate, anchorDate, areaBy, gensetById]);

  const gensetHealthCounts = useMemo<KpiGensetHealthCounts>(() => {
    let ready = 0;
    let attention = 0;
    let critical = 0;
    for (const row of gensetLogs) {
      if (row.standbyVerdict === 'READY') ready += 1;
      else if (row.standbyVerdict === 'NEEDS_ATTENTION') attention += 1;
      else if (row.standbyVerdict === 'CRITICAL') critical += 1;
    }
    return { ready, attention, critical, totalChecklist: ready + attention + critical };
  }, [gensetLogs]);

  return {
    startDate,
    hasDataset: Boolean(dataset),
    loading,
    errMsg,
    operatorRows,
    summary,
    categoryCounts,
    stationCounts,
    gensetLogs,
    gensets: dataset?.gensets ?? [],
    gensetHealthCounts,
    accomplishmentMatrix,
  };
}
