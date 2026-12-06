'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { enqueueOfflineReport } from '@/lib/offline-queue';
import { newClientId } from '@/lib/offline-sync-core';
import { getErrorMessage, isNetworkErrorMessage } from '@/lib/error-utils';
import {
  ACCOMPLISHMENT_REPORT_COLUMNS,
  ACCOMPLISHMENT_REPORT_COLUMNS_058,
  buildOwnActivityOrFilter,
  DAILY_ACTIVITY_REPORT_COLUMNS,
  fetchPaviaReadingsForReport,
} from '@/lib/query-columns';
import type { DailyActivityRow } from '@/lib/activity-types';
import { buildReportEntriesFromSources, type AccomplishmentEntry, type AccomplishmentReportRow, type PaviaDailyReadingForReport } from '@/lib/accomplishment-form';
import { formatShortDayDate } from '@/lib/date';
import AccomplishmentFormSheet from '@/components/AccomplishmentFormSheet';
import AccomplishmentEntryEditor from '@/components/AccomplishmentEntryEditor';
import EmployeeAccomplishmentGenerator from '@/components/EmployeeAccomplishmentGenerator';
import AccomplishmentInboxPanel from '@/components/reports/AccomplishmentInboxPanel';
import BulkAccomplishmentPrintModal from '@/components/reports/BulkAccomplishmentPrintModal';
import SignaturePadModal, { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import { isMissingSignatureSchemaError, stripSignatureColumns } from '@/lib/signature-utils';
import { SampleBadge } from '@/components/SampleBadge';
import { NAV_TAB_SYNC_EVENT, resolveReportsTab, type ReportsTabId } from '@/lib/navigation';
import { AlertBanner, Badge, DatePickerButton, SegmentedTabs } from '@/components/ui';
import { buildPrintDocumentTitle, printDocument } from '@/lib/print-document';

export interface HeadOption {
  id: string;
  full_name: string | null;
  role: string;
  job_title: string | null;
}

export interface OperatorOption {
  id: string;
  full_name: string;
  position: string | null;
  department_head_id?: string | null;
}

export interface ShiftOption {
  id: string;
  code: string;
  description: string | null;
}

interface Props {
  orgId: string;
  userId: string;
  userName: string;
  userRole: string;
  userJobTitle: string | null;
  userSignatureData?: string | null;
  operatorId: string | null;
  today: string;
  initialTab?: string;
  canVerify: boolean;
  canLogSample?: boolean;
  heads: HeadOption[];
  operators: OperatorOption[];
  shifts: ShiftOption[];
  areas: Array<{ id: string; code: string; name: string | null }>;
  initialActivities: DailyActivityRow[];
  initialPaviaReadings?: PaviaDailyReadingForReport[];
  initialReports: AccomplishmentReportRow[];
  migrationMissing?: boolean;
  error?: string;
}

function emptyEntry(idx: number): AccomplishmentEntry {
  return {
    id: `manual-${Date.now()}-${idx}`,
    source_activity_id: null,
    column_id: null,
    others_specify: 'W.M',
    location_project: '',
    location_ph: '',
    location_blk: '',
    location_lot: '',
    time_started: '',
    time_finished: '',
    remarks: '',
  };
}

export default function AccomplishmentReports(p: Props) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const areaCodeById = useMemo(() => new Map(p.areas.map((a) => [a.id, a.code])), [p.areas]);
  const opById = useMemo(() => new Map(p.operators.map((o) => [o.id, o])), [p.operators]);
  const headById = useMemo(() => new Map(p.heads.map((h) => [h.id, h])), [p.heads]);

  const canSubmitRealReport = p.userRole === 'admin' || p.userRole === 'operator';
  const sampleOnlyReport = !canSubmitRealReport && Boolean(p.canLogSample);
  const canSubmitReport = canSubmitRealReport || sampleOnlyReport;
  const canReviewRole = p.userRole === 'admin' || p.userRole === 'manager';

  const myOp = p.operatorId ? opById.get(p.operatorId) : undefined;
  const defaultHeadId = myOp?.department_head_id ?? p.heads[0]?.id ?? '';

  const [reports, setReports] = useState<AccomplishmentReportRow[]>(p.initialReports);
  const [reportDate, setReportDate] = useState<string>(p.today);
  const resolvedInitialTab = resolveReportsTab(p.initialTab, {
    canVerify: p.canVerify,
    canSubmitReport,
    canReviewRole,
  });
  const [tab, setTab] = useState<ReportsTabId>(resolvedInitialTab);

  useEffect(() => {
    setTab(resolveReportsTab(p.initialTab, { canVerify: p.canVerify, canSubmitReport, canReviewRole }));
  }, [p.initialTab, p.canVerify, canSubmitReport, canReviewRole]);

  function handleTabChange(nextTab: ReportsTabId) {
    setTab(nextTab);
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.set('tab', nextTab);
      window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
      window.dispatchEvent(new Event(NAV_TAB_SYNC_EVENT));
    }
  }
  const [inboxFilter, setInboxFilter] = useState<'pending' | 'checked' | 'all'>('pending');
  const [inboxScope, setInboxScope] = useState<'mine' | 'org'>(p.userRole === 'manager' ? 'mine' : 'org');

  // Find existing report for current user + selected date
  const existingForDate = useMemo(
    () =>
      reports.find(
        (r) =>
          r.report_date === reportDate &&
          (r.submitted_by === p.userId || (p.operatorId && r.operator_id === p.operatorId)),
      ) ?? null,
    [reports, reportDate, p.userId, p.operatorId],
  );

  const initialAutoEntries = useMemo(() => {
    const dayActs = p.initialActivities.filter((a) => !a.is_sample && a.activity_date === reportDate);
    const dayPavia = (p.initialPaviaReadings ?? []).filter((r) => r.reading_date === reportDate);
    const mapped = buildReportEntriesFromSources({
      activities: dayActs,
      paviaReadings: dayPavia,
      areaCodeById,
    });
    return mapped.length ? mapped : [emptyEntry(0)];
  }, [p.initialActivities, p.initialPaviaReadings, reportDate, areaCodeById]);

  const [editingId, setEditingId] = useState<string | null>(existingForDate?.id ?? null);
  const [entries, setEntries] = useState<AccomplishmentEntry[]>(() => {
    const dayActs = p.initialActivities.filter((a) => !a.is_sample && a.activity_date === reportDate);
    const dayPavia = (p.initialPaviaReadings ?? []).filter((r) => r.reading_date === reportDate);
    if (!existingForDate) return initialAutoEntries;
    if (existingForDate.status === 'draft' || existingForDate.status === 'returned') {
      const mapped = buildReportEntriesFromSources({
        activities: dayActs,
        paviaReadings: dayPavia,
        areaCodeById,
      });
      const base = existingForDate.entries.length ? existingForDate.entries : [];
      const seen = new Set(base.map((e) => e.source_activity_id).filter(Boolean));
      const merged = [...base, ...mapped.filter((m) => m.source_activity_id && !seen.has(m.source_activity_id))];
      return merged.length ? merged : [emptyEntry(0)];
    }
    return existingForDate.entries.length ? existingForDate.entries : [emptyEntry(0)];
  });
  const [assignedHeadId, setAssignedHeadId] = useState<string>(
    existingForDate?.assigned_head_id ?? defaultHeadId,
  );
  const [shiftTypeId, setShiftTypeId] = useState<string>(existingForDate?.shift_type_id ?? '');
  const [preparedName, setPreparedName] = useState<string>(
    existingForDate?.prepared_by_name || myOp?.full_name || p.userName,
  );
  const [preparedTitle, setPreparedTitle] = useState<string>(
    existingForDate?.prepared_by_title || myOp?.position || p.userJobTitle || 'Project & Maintenance Staff',
  );
  const [summaryNotes, setSummaryNotes] = useState<string>(existingForDate?.summary_notes ?? '');
  const [selectedInboxId, setSelectedInboxId] = useState<string | null>(null);
  const [headRemarksInput, setHeadRemarksInput] = useState<string>('');
  const [showPreview, setShowPreview] = useState<boolean>(true);
  const [bulkPrintOpen, setBulkPrintOpen] = useState<boolean>(false);
  const [profileSig, setProfileSig] = useState<string | null>(p.userSignatureData ?? null);
  const [preparedSig, setPreparedSig] = useState<string | null>(
    existingForDate?.prepared_signature_data ?? p.userSignatureData ?? null,
  );
  const [reportSigCache, setReportSigCache] = useState<Record<string, { prepared: string | null; checked: string | null }>>({});
  const [sigModalMode, setSigModalMode] = useState<'prepared' | 'profile' | null>(null);
  useEffect(() => {
    if (window.innerWidth <= 640) setShowPreview(false);
  }, []);
  useEffect(() => {
    const onSigUpdated = (e: Event) => {
      const next = (e as CustomEvent<string | null>).detail ?? null;
      setProfileSig(next);
      setPreparedSig((prev) => prev ?? next);
    };
    window.addEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
    return () => window.removeEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigUpdated);
  }, []);
  const [isSample, setIsSample] = useState<boolean>(
    sampleOnlyReport ? true : Boolean(existingForDate?.is_sample),
  );
  const [busy, setBusy] = useState<boolean>(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    p.error ? { kind: 'err', text: p.error } : null,
  );

  function mergeActivitiesIntoEntries(
    existing: AccomplishmentEntry[],
    acts: DailyActivityRow[],
    paviaReadings: PaviaDailyReadingForReport[] = [],
  ): AccomplishmentEntry[] {
    const mapped = buildReportEntriesFromSources({
      activities: acts,
      paviaReadings,
      areaCodeById,
    });
    if (!mapped.length) return existing.length ? existing : [emptyEntry(0)];

    // Keep non-empty manual rows or previously edited activity rows, and auto-append any newly logged activities
    const isStarterBlank = (e: AccomplishmentEntry) =>
      !e.source_activity_id && !e.location_project.trim() && !e.remarks.trim() && !e.time_started.trim();
    const meaningfulExisting = existing.filter((e) => !isStarterBlank(e));
    const seenActivityIds = new Set(meaningfulExisting.map((e) => e.source_activity_id).filter(Boolean));
    const newOnes = mapped.filter((m) => m.source_activity_id && !seenActivityIds.has(m.source_activity_id));
    const merged = [...meaningfulExisting, ...newOnes];
    return merged.length ? merged : [emptyEntry(0)];
  }

  async function fetchAndSyncActivitiesForDate(targetDate: string, baseEntries: AccomplishmentEntry[], isEditable: boolean) {
    if (!isEditable) return;
    const ownFilter = buildOwnActivityOrFilter(p.userId, p.operatorId);
    let q = sb
      .from('daily_activities')
      .select(DAILY_ACTIVITY_REPORT_COLUMNS)
      .eq('organization_id', p.orgId)
      .eq('is_sample', false)
      .eq('activity_date', targetDate)
      .order('started_at', { ascending: true });
    if (ownFilter) q = q.or(ownFilter);
    const [{ data, error }, paviaRes] = await Promise.all([
      q,
      fetchPaviaReadingsForReport<PaviaDailyReadingForReport>(sb, {
        orgId: p.orgId,
        readingDate: targetDate,
        operatorId: p.operatorId,
        userId: p.userId,
        matchBy: 'own',
      }),
    ]);
    const paviaRows = paviaRes.data;
    const mine =
      !error && data
        ? (data as DailyActivityRow[]).filter(
            (a) =>
              a.logged_by === p.userId ||
              (p.operatorId && (a.lead_operator_id === p.operatorId || a.crew_operator_ids?.includes(p.operatorId))),
          )
        : [];
    if (mine.length || paviaRows.length) {
      setEntries(mergeActivitiesIntoEntries(baseEntries, mine, paviaRows));
    }
    const syncWarnings = [
      error ? `Activities: ${error.message}` : null,
      paviaRes.error ? `Pavia Plant readings: ${paviaRes.error}` : null,
    ].filter((x): x is string => Boolean(x));
    if (syncWarnings.length) {
      setMsg({ kind: 'err', text: `Partial sync warning (${syncWarnings.join(' · ')}). Some logged rows may be missing.` });
    }
  }

  async function loadDateIntoEditor(nextDate: string) {
    setReportDate(nextDate);
    setMsg(null);
    const found = reports.find(
      (r) =>
        r.report_date === nextDate &&
        (r.submitted_by === p.userId || (p.operatorId && r.operator_id === p.operatorId)),
    );
    if (found) {
      const base = found.entries.length ? found.entries : [emptyEntry(0)];
      setEditingId(found.id);
      setIsSample(Boolean(found.is_sample));
      setEntries(base);
      setAssignedHeadId(found.assigned_head_id ?? defaultHeadId);
      setShiftTypeId(found.shift_type_id ?? '');
      setPreparedName(found.prepared_by_name || myOp?.full_name || p.userName);
      setPreparedTitle(found.prepared_by_title || myOp?.position || p.userJobTitle || 'Project & Maintenance Staff');
      setPreparedSig(found.prepared_signature_data ?? reportSigCache[found.id]?.prepared ?? profileSig ?? null);
      setSummaryNotes(found.summary_notes ?? '');
      if (found.status === 'draft' || found.status === 'returned') {
        await fetchAndSyncActivitiesForDate(nextDate, base, true);
      }
    } else {
      setEditingId(null);
      setIsSample(sampleOnlyReport);
      const dayActs = p.initialActivities.filter((a) => !a.is_sample && a.activity_date === nextDate);
      const dayPavia = (p.initialPaviaReadings ?? []).filter((r) => r.reading_date === nextDate);
      const mapped = buildReportEntriesFromSources({
        activities: dayActs,
        paviaReadings: dayPavia,
        areaCodeById,
      });
      const base = mapped.length ? mapped : [emptyEntry(0)];
      setEntries(base);
      setAssignedHeadId(defaultHeadId);
      setShiftTypeId('');
      setPreparedName(myOp?.full_name || p.userName);
      setPreparedTitle(myOp?.position || p.userJobTitle || 'Project & Maintenance Staff');
      setPreparedSig(profileSig ?? null);
      setSummaryNotes('');
      await fetchAndSyncActivitiesForDate(nextDate, base, true);
    }
  }

  async function pullActivitiesForDate() {
    setBusy(true);
    setMsg(null);
    const ownFilter = buildOwnActivityOrFilter(p.userId, p.operatorId);
    let q = sb
      .from('daily_activities')
      .select(DAILY_ACTIVITY_REPORT_COLUMNS)
      .eq('organization_id', p.orgId)
      .eq('is_sample', false)
      .eq('activity_date', reportDate)
      .order('started_at', { ascending: true });
    if (ownFilter) q = q.or(ownFilter);
    const [{ data, error }, paviaRes] = await Promise.all([
      q,
      fetchPaviaReadingsForReport<PaviaDailyReadingForReport>(sb, {
        orgId: p.orgId,
        readingDate: reportDate,
        operatorId: p.operatorId,
        userId: p.userId,
        matchBy: 'own',
      }),
    ]);
    const paviaRows = paviaRes.data;
    setBusy(false);
    const sourceErrors = [
      error ? error.message : null,
      paviaRes.error ? `Pavia Plant readings: ${paviaRes.error}` : null,
    ].filter((x): x is string => Boolean(x));
    if (error && !paviaRows.length) {
      setMsg({ kind: 'err', text: sourceErrors.join(' · ') });
      return;
    }
    const mine = ((data ?? []) as DailyActivityRow[]).filter(
      (a) =>
        a.logged_by === p.userId ||
        (p.operatorId && (a.lead_operator_id === p.operatorId || a.crew_operator_ids?.includes(p.operatorId))),
    );
    const mapped = buildReportEntriesFromSources({
      activities: mine,
      paviaReadings: paviaRows,
      areaCodeById,
    });
    if (!mapped.length) {
      setMsg({
        kind: 'err',
        text: sourceErrors.length
          ? `Could not load all activity sources (${sourceErrors.join(' · ')}). No rows found for ${reportDate}.`
          : `No logged activities found for ${reportDate}. You can add rows manually below.`,
      });
      return;
    }
    setEntries(mapped);
    if (sourceErrors.length) {
      setMsg({
        kind: 'err',
        text: `Loaded ${mapped.length} row${mapped.length === 1 ? '' : 's'}, but encountered an error (${sourceErrors.join(' · ')}). Some rows may be missing.`,
      });
      return;
    }
    setMsg({ kind: 'ok', text: `Loaded ${mapped.length} logged activit${mapped.length === 1 ? 'y' : 'ies'} for ${reportDate}.` });
  }

  function updateEntry(idx: number, patch: Partial<AccomplishmentEntry>) {
    setEntries((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  /** Primary key for a report that is being created, kept across attempts so a retry after a lost
   *  response cannot create a second report. Cleared once the report is saved or queued. */
  const newReportRef = useRef<{ key: string; id: string } | null>(null);

  async function saveReport(targetStatus: 'draft' | 'submitted') {
    if (targetStatus === 'submitted' && !assignedHeadId) {
      setMsg({ kind: 'err', text: 'Please select an Assigned Department Head before sending.' });
      return;
    }
    const cleanEntries = entries.filter(
      (e) =>
        e.column_id ||
        e.others_specify.trim() ||
        e.location_project.trim() ||
        e.remarks.trim() ||
        e.time_started.trim(),
    );
    if (targetStatus === 'submitted' && !cleanEntries.length) {
      setMsg({ kind: 'err', text: 'Add at least one accomplishment row before sending.' });
      return;
    }

    setBusy(true);
    setMsg(null);
    const payload = {
      organization_id: p.orgId,
      report_date: reportDate,
      shift_type_id: shiftTypeId || null,
      operator_id: p.operatorId || null,
      submitted_by: p.userId,
      assigned_head_id: assignedHeadId || null,
      prepared_by_name: preparedName.trim() || p.userName,
      prepared_by_title: preparedTitle.trim() || 'Project & Maintenance Staff',
      prepared_signature_data: preparedSig ?? null,
      status: targetStatus,
      entries: cleanEntries,
      summary_notes: summaryNotes.trim() || null,
      is_sample: sampleOnlyReport ? true : (p.canLogSample ? isSample : false),
      ...(targetStatus === 'submitted' ? { submitted_at: new Date().toISOString() } : {}),
    };

    const expectedUpdatedAt = editingId ? (existingForDate?.updated_at ?? null) : null;

    const newReportKey = `${reportDate}|${payload.is_sample}`;
    if (!editingId && newReportRef.current?.key !== newReportKey) {
      newReportRef.current = { key: newReportKey, id: newClientId() };
    }
    const newReportId = editingId ? null : (newReportRef.current?.id ?? null);
    const queueReport = async () => {
      await enqueueOfflineReport(editingId, newReportId ? { ...payload, id: newReportId } : payload, p.userId, {
        expectedUpdatedAt,
      });
      newReportRef.current = null;
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await queueReport();
      setBusy(false);
      setMsg({
        kind: 'ok',
        text: 'Offline detected — report queued on this device and will auto-send when signal returns.',
      });
      return;
    }

    try {
      const savePayloadOnce = (pl: Record<string, unknown>, cols: string) =>
        editingId
          ? sb.from('accomplishment_reports').update(pl as never).eq('id', editingId).select(cols).single()
          : sb
              .from('accomplishment_reports')
              .insert({ ...pl, id: newReportId as string } as never)
              .select(cols)
              .single();

      let res = await savePayloadOnce(payload, ACCOMPLISHMENT_REPORT_COLUMNS_058);
      if (res.error && isMissingSignatureSchemaError(res.error)) {
        res = await savePayloadOnce(stripSignatureColumns(payload), ACCOMPLISHMENT_REPORT_COLUMNS);
      }
      if (!editingId && res.error?.code === '23505') {
        // An earlier attempt already created this report; apply the current values to it.
        res = await sb
          .from('accomplishment_reports')
          .update(payload as never)
          .eq('id', newReportId as string)
          .select(ACCOMPLISHMENT_REPORT_COLUMNS_058)
          .single();
        if (res.error && isMissingSignatureSchemaError(res.error)) {
          res = await sb
            .from('accomplishment_reports')
            .update(stripSignatureColumns(payload) as never)
            .eq('id', newReportId as string)
            .select(ACCOMPLISHMENT_REPORT_COLUMNS)
            .single();
        }
      }

      setBusy(false);
      if (res.error || !res.data) {
        const errText = res.error?.message ?? 'Failed to save report.';
        if (isNetworkErrorMessage(errText)) {
          await queueReport();
          setMsg({
            kind: 'ok',
            text: 'Weak signal — report saved offline and will auto-sync when connection returns.',
          });
          return;
        }
        setMsg({ kind: 'err', text: errText });
        return;
      }
      const saved = res.data as unknown as AccomplishmentReportRow;
      newReportRef.current = null;
      setEditingId(saved.id);
      if (saved.prepared_signature_data !== undefined || saved.checked_signature_data !== undefined) {
        setReportSigCache((prev) => ({
          ...prev,
          [saved.id]: {
            prepared: saved.prepared_signature_data ?? null,
            checked: saved.checked_signature_data ?? null,
          },
        }));
        if (saved.prepared_signature_data !== undefined) {
          setPreparedSig(saved.prepared_signature_data ?? null);
        }
      }
      setReports((prev) => {
        const idx = prev.findIndex((r) => r.id === saved.id);
        return idx >= 0 ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev];
      });
      setMsg({
        kind: 'ok',
        text:
          targetStatus === 'submitted'
            ? `Report sent to ${headById.get(assignedHeadId)?.full_name ?? 'Assigned Head'}.`
            : 'Draft saved.',
      });
    } catch (err: unknown) {
      const errText = getErrorMessage(err, 'Failed to save report.');
      if (!navigator.onLine || isNetworkErrorMessage(errText)) {
        await queueReport();
        setBusy(false);
        setMsg({
          kind: 'ok',
          text: 'Connection lost — report queued offline and will auto-sync when signal returns.',
        });
        return;
      }
      setBusy(false);
      setMsg({ kind: 'err', text: errText });
    }
  }

  async function reviewReport(report: AccomplishmentReportRow, nextStatus: 'checked' | 'returned') {
    setBusy(true);
    setMsg(null);
    const patch =
      nextStatus === 'checked'
        ? {
            status: 'checked' as const,
            checked_by: p.userId,
            checked_by_name: p.userName,
            checked_by_title: p.userJobTitle || 'Project Head/Technical Head',
            checked_signature_data: profileSig ?? null,
            checked_at: new Date().toISOString(),
            head_remarks: headRemarksInput.trim() || null,
          }
        : {
            status: 'returned' as const,
            checked_signature_data: null,
            head_remarks: headRemarksInput.trim() || 'Please review and update entries.',
          };

    let { data, error } = await sb
      .from('accomplishment_reports')
      .update(patch)
      .eq('id', report.id)
      .select(ACCOMPLISHMENT_REPORT_COLUMNS_058)
      .single();

    if (error && isMissingSignatureSchemaError(error)) {
      const retry = await sb
        .from('accomplishment_reports')
        .update(stripSignatureColumns(patch) as never)
        .eq('id', report.id)
        .select(ACCOMPLISHMENT_REPORT_COLUMNS)
        .single();
      data = retry.data as unknown as typeof data;
      error = retry.error;
    }

    setBusy(false);
    if (error || !data) {
      setMsg({ kind: 'err', text: error?.message ?? 'Failed to update report.' });
      return;
    }
    const updated = data as unknown as AccomplishmentReportRow;
    setReportSigCache((prev) => ({
      ...prev,
      [updated.id]: {
        prepared: updated.prepared_signature_data ?? prev[updated.id]?.prepared ?? null,
        checked: updated.checked_signature_data ?? null,
      },
    }));
    setReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setMsg({
      kind: 'ok',
      text: nextStatus === 'checked' ? 'Report checked and approved.' : 'Report returned for revision.',
    });
  }

  const scopedReports = useMemo(
    () => (inboxScope === 'mine' ? reports.filter((r) => r.assigned_head_id === p.userId) : reports),
    [reports, inboxScope, p.userId],
  );

  const inboxReports = useMemo(() => {
    return scopedReports.filter((r) => {
      if (inboxFilter === 'pending') return r.status === 'submitted';
      if (inboxFilter === 'checked') return r.status === 'checked';
      return r.status !== 'draft';
    });
  }, [scopedReports, inboxFilter]);

  const pendingCount = useMemo(
    () => scopedReports.filter((r) => r.status === 'submitted').length,
    [scopedReports],
  );

  const rawSelectedInboxReport = useMemo(
    () => inboxReports.find((r) => r.id === selectedInboxId) ?? inboxReports[0] ?? null,
    [inboxReports, selectedInboxId],
  );

  const selectedInboxReport = useMemo(() => {
    if (!rawSelectedInboxReport) return null;
    const cached = reportSigCache[rawSelectedInboxReport.id];
    if (!cached) return rawSelectedInboxReport;
    return {
      ...rawSelectedInboxReport,
      prepared_signature_data: rawSelectedInboxReport.prepared_signature_data ?? cached.prepared,
      checked_signature_data: rawSelectedInboxReport.checked_signature_data ?? cached.checked,
    };
  }, [rawSelectedInboxReport, reportSigCache]);

  const activeReportForMy = useMemo(() => {
    if (!existingForDate) return null;
    const cached = reportSigCache[existingForDate.id];
    if (!cached) return existingForDate;
    return {
      ...existingForDate,
      prepared_signature_data: existingForDate.prepared_signature_data ?? cached.prepared,
      checked_signature_data: existingForDate.checked_signature_data ?? cached.checked,
    };
  }, [existingForDate, reportSigCache]);
  const isLocked = activeReportForMy?.status === 'checked';

  useEffect(() => {
    const candidates = [existingForDate, rawSelectedInboxReport].filter(
      (r): r is AccomplishmentReportRow =>
        Boolean(r && r.id && r.prepared_signature_data === undefined && r.checked_signature_data === undefined && !reportSigCache[r.id]),
    );
    const ids = Array.from(new Set(candidates.map((c) => c.id)));
    if (ids.length === 0) return;
    let cancelled = false;
    void (async () => {
      const { data, error } = await sb
        .from('accomplishment_reports')
        .select('id, prepared_signature_data, checked_signature_data')
        .in('id', ids);
      if (cancelled) return;
      if (error && isMissingSignatureSchemaError(error)) {
        setReportSigCache((prev) => {
          const next = { ...prev };
          for (const id of ids) next[id] = { prepared: null, checked: null };
          return next;
        });
        return;
      }
      if (!error && Array.isArray(data)) {
        setReportSigCache((prev) => {
          const next = { ...prev };
          for (const row of data as Array<{ id: string; prepared_signature_data?: string | null; checked_signature_data?: string | null }>) {
            next[row.id] = {
              prepared: row.prepared_signature_data ?? null,
              checked: row.checked_signature_data ?? null,
            };
          }
          return next;
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [existingForDate, rawSelectedInboxReport, reportSigCache, sb]);

  return (
    <div className="card-pad w-full" style={{ maxWidth: 1360, margin: '0 auto', display: 'grid', gap: 12 }}>
      {/* Top Toolbar */}
      <div className="no-print card mobile-toolbar-compact" style={{ padding: '10px 14px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <h1 className="page-title" style={{ fontSize: 15 }}>Daily Accomplishment Reports</h1>
          <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
            BPEMS-F-002 · End-of-Shift Technical &amp; Project Report
          </span>
        </div>

        {p.canVerify && (canSubmitReport || canReviewRole) && (
          <SegmentedTabs
            ariaLabel="Accomplishment report view"
            size="sm"
            className="mobile-full-tabs"
            value={tab}
            onChange={handleTabChange}
            items={[
              { id: 'inbox', label: `Head Inbox${pendingCount > 0 ? ` (${pendingCount})` : ''}` },
              ...(canReviewRole ? [{ id: 'generate' as const, label: 'Generate Employee Report' }] : []),
              ...(canSubmitReport
                ? [{ id: 'my' as const, label: sampleOnlyReport ? 'My Sample Report' : 'My Shift Report' }]
                : []),
            ]}
          />
        )}

        <div className="mobile-action-grid" style={{ marginLeft: 'auto' }}>
          {p.canVerify && (
            <a
              href="/api/reports/leave-export"
              className="btn"
              style={{ fontSize: 12, textDecoration: 'none' }}
              title="Download annual Leave & Holiday Worked CSV"
            >
              Leave/Holiday Export
            </a>
          )}
          {tab !== 'generate' && (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => setBulkPrintOpen(true)}
              >
                Bulk Print Checked
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() =>
                  printDocument({
                    title: buildPrintDocumentTitle([
                      'BPEMS-F-002',
                      tab === 'inbox' && selectedInboxReport
                        ? selectedInboxReport.prepared_by_name
                        : preparedName || p.userName,
                      tab === 'inbox' && selectedInboxReport
                        ? selectedInboxReport.report_date
                        : reportDate,
                    ]),
                    preset: 'a4-landscape',
                  })
                }
              >
                Print / Save PDF
              </button>
            </>
          )}
        </div>
      </div>

      {p.migrationMissing && (
        <AlertBanner className="no-print" tone="warn">
          Database migration <code>014_accomplishment_reports.sql</code> has not been applied yet. You can preview and print forms, and once you run migration <code>014</code> in Supabase SQL Editor, saving and sending to heads will be live.
        </AlertBanner>
      )}

      {msg && (
        <AlertBanner className="no-print" tone={msg.kind === 'err' ? 'danger' : 'ok'}>
          {msg.text}
        </AlertBanner>
      )}

      {/* HEAD INBOX TAB */}
      {tab === 'inbox' && p.canVerify && (
        <AccomplishmentInboxPanel
          inboxScope={inboxScope}
          onChangeScope={setInboxScope}
          inboxFilter={inboxFilter}
          onChangeFilter={setInboxFilter}
          pendingCount={pendingCount}
          inboxReports={inboxReports}
          selectedInboxReport={selectedInboxReport}
          headById={headById}
          headRemarksInput={headRemarksInput}
          onChangeHeadRemarks={setHeadRemarksInput}
          canReviewRole={canReviewRole}
          canSubmitReport={canSubmitReport}
          hasProfileSignature={Boolean(profileSig)}
          onManageSignature={() => setSigModalMode('profile')}
          busy={busy}
          onSelectReport={(r) => {
            setSelectedInboxId(r.id);
            setHeadRemarksInput(r.head_remarks ?? '');
          }}
          onReviewReport={(r, decision) => void reviewReport(r, decision)}
          onSwitchTab={setTab}
          onOpenBulkPrint={() => setBulkPrintOpen(true)}
        />
      )}

      {/* GENERATE EMPLOYEE REPORT TAB (Admin & Department Head) */}
      {tab === 'generate' && canReviewRole && (
        <EmployeeAccomplishmentGenerator
          orgId={p.orgId}
          today={p.today}
          userName={p.userName}
          userJobTitle={p.userJobTitle}
          operators={p.operators}
          heads={p.heads}
          areas={p.areas}
        />
      )}

      {/* MY SHIFT REPORT TAB */}
      {tab === 'my' && canSubmitReport && (
        <div style={{ display: 'grid', gap: 12 }}>
          <div className="no-print card mobile-toolbar-compact" style={{ padding: 14, display: 'grid', gap: 12 }}>
            {activeReportForMy?.status === 'returned' && activeReportForMy.head_remarks && (
              <div style={{ padding: '8px 12px', borderRadius: 6, background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', color: 'var(--danger-fg)', fontSize: 12.5 }}>
                <strong>Returned by Head:</strong> {activeReportForMy.head_remarks}
              </div>
            )}

            <div className="report-meta-grid--structured">
              <div className="field-label report-meta-span-3" style={{ fontSize: 12 }}>
                <span>Report Date</span>
                <DatePickerButton
                  value={reportDate}
                  today={p.today}
                  showYear
                  ariaLabel="Report Date"
                  className="date-picker-input"
                  onChange={(next) => {
                    if (next) loadDateIntoEditor(next);
                  }}
                />
              </div>

              <label className="field-label report-meta-span-4" style={{ fontSize: 12 }}>
                Shift
                <select
                  className="input"
                  value={shiftTypeId}
                  disabled={isLocked}
                  onChange={(e) => setShiftTypeId(e.target.value)}
                >
                  <option value="">— Select Shift —</option>
                  {p.shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code}{s.description ? ` · ${s.description}` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-label report-meta-span-5" style={{ fontSize: 12 }}>
                Assigned Department Head *
                <select
                  className="input"
                  value={assignedHeadId}
                  disabled={isLocked}
                  onChange={(e) => setAssignedHeadId(e.target.value)}
                >
                  <option value="">— Select Head —</option>
                  {p.heads.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.full_name ?? h.id}{h.job_title ? ` (${h.job_title})` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field-label report-meta-span-6" style={{ fontSize: 12 }}>
                Prepared By
                <input
                  className="input"
                  value={preparedName}
                  disabled={isLocked}
                  onChange={(e) => setPreparedName(e.target.value)}
                />
              </label>

              <label className="field-label report-meta-span-6" style={{ fontSize: 12 }}>
                Designation / Title
                <input
                  className="input"
                  value={preparedTitle}
                  disabled={isLocked}
                  onChange={(e) => setPreparedTitle(e.target.value)}
                />
              </label>

              <div className="report-meta-span-12 report-sig-strip">
                <div className="row-wrap" style={{ gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>
                    {isLocked ? 'Prepared Signature' : 'Prepared Signature (Profile, Optional)'}
                  </span>
                  {(isLocked ? (activeReportForMy?.prepared_signature_data ?? null) : preparedSig) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={(isLocked ? activeReportForMy?.prepared_signature_data : preparedSig) ?? ''}
                      alt="Prepared signature"
                      className="report-sig-thumb"
                    />
                  ) : (
                    <span className="text-secondary-xs">Not attached · uses printed name</span>
                  )}
                </div>
                {!isLocked && (
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-xs"
                      onClick={() => setSigModalMode('prepared')}
                    >
                      {preparedSig ? 'Change Signature' : '+ Attach Signature'}
                    </button>
                    {preparedSig && (
                      <button
                        type="button"
                        className="btn btn-xs btn-danger-soft"
                        onClick={() => setPreparedSig(null)}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {sampleOnlyReport ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', padding: '7px 10px', borderRadius: 6, background: 'var(--warn-bg)', color: 'var(--warn-fg)', border: '1px solid var(--warn-border)', fontSize: 12, fontWeight: 600 }}>
                <span>Sample mode only — department head reports auto-delete in 24h (real accomplishment reports are submitted by operators or admins).</span>
                {activeReportForMy?.is_sample && <SampleBadge expiresAt={activeReportForMy.sample_expires_at} />}
              </div>
            ) : p.canLogSample && (
              <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', padding: '7px 10px', borderRadius: 6, background: 'var(--warn-bg)', color: 'var(--warn-fg)', border: '1px solid var(--warn-border)', fontSize: 12, fontWeight: 600, cursor: editingId || isLocked ? 'default' : 'pointer' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={isSample}
                    disabled={Boolean(editingId) || isLocked}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setIsSample(next);
                      const matching = reports.find(
                        (r) =>
                          r.report_date === reportDate &&
                          Boolean(r.is_sample) === next &&
                          (r.submitted_by === p.userId || (p.operatorId && r.operator_id === p.operatorId)),
                      );
                      setEditingId(matching?.id ?? null);
                    }}
                  />
                  <span>Log as sample (auto-deletes in 24h)</span>
                </span>
                {activeReportForMy?.is_sample && <SampleBadge expiresAt={activeReportForMy.sample_expires_at} />}
              </label>
            )}

            <div className="row-between-wrap" style={{ gap: 8 }}>
              <div className="row-xs" style={{ gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Activity Entries</strong>
                <Badge tone="neutral" size="sm">{entries.length}</Badge>
              </div>
              <div className="mobile-action-grid">
                <button type="button" className="btn btn-sm" disabled={busy || isLocked} onClick={pullActivitiesForDate}>
                  Load Logged Activities ({formatShortDayDate(reportDate)})
                </button>
                <button
                  type="button"
                  className="btn btn-add btn-sm"
                  disabled={isLocked}
                  onClick={() => setEntries((prev) => [...prev, emptyEntry(prev.length)])}
                >
                  + Add Row
                </button>
              </div>
            </div>

            <AccomplishmentEntryEditor
              entries={entries}
              isLocked={isLocked}
              onUpdate={updateEntry}
              onRemove={(idx) => setEntries((prev) => prev.filter((_, i) => i !== idx))}
            />

            <div className="report-editor-footer">
              <button type="button" className="btn" onClick={() => setShowPreview((v) => !v)}>
                {showPreview ? 'Hide Form Preview' : 'Show Official Form Preview'}
              </button>

              <div className="mobile-action-grid">
                <button type="button" className="btn" disabled={busy || isLocked} onClick={() => saveReport('draft')}>
                  Save Draft
                </button>
                <button type="button" className="btn btn-primary" disabled={busy || isLocked} onClick={() => saveReport('submitted')}>
                  {activeReportForMy?.status === 'submitted' ? 'Update & Re-send to Head' : 'Send to Assigned Head'}
                </button>
              </div>
            </div>
          </div>

          {showPreview && (
            <AccomplishmentFormSheet
              reportDate={reportDate}
              entries={entries}
              preparedByName={preparedName}
              preparedByTitle={preparedTitle}
              preparedSignatureUrl={
                activeReportForMy && activeReportForMy.status !== 'draft' && activeReportForMy.status !== 'returned'
                  ? (activeReportForMy.prepared_signature_data ?? null)
                  : preparedSig
              }
              checkedByName={
                activeReportForMy?.checked_by_name ||
                (activeReportForMy?.status === 'checked' && activeReportForMy.checked_by
                  ? headById.get(activeReportForMy.checked_by)?.full_name
                  : null)
              }
              checkedByTitle={
                activeReportForMy?.checked_by_title ||
                (activeReportForMy?.status === 'checked' && activeReportForMy.checked_by
                  ? headById.get(activeReportForMy.checked_by)?.job_title
                  : null)
              }
              checkedSignatureUrl={
                activeReportForMy?.status === 'checked' ? activeReportForMy?.checked_signature_data : null
              }
              status={activeReportForMy?.status}
              submittedAt={activeReportForMy?.submitted_at}
              checkedAt={activeReportForMy?.checked_at}
              isSample={Boolean(editingId ? activeReportForMy?.is_sample : isSample)}
            />
          )}
        </div>
      )}

      {bulkPrintOpen && (
        <BulkAccomplishmentPrintModal
          open={bulkPrintOpen}
          onClose={() => setBulkPrintOpen(false)}
          orgId={p.orgId}
          userId={p.userId}
          today={p.today}
          canVerify={p.canVerify}
          initialScope={inboxScope}
          operators={p.operators}
          headById={headById}
        />
      )}

      <SignaturePadModal
        open={sigModalMode !== null}
        initialSignature={sigModalMode === 'prepared' ? (preparedSig ?? profileSig) : profileSig}
        title="My Digital Signature"
        subtitle="Saved to your private profile and stamped server-side when you submit or verify."
        saveToProfile
        allowSaveToProfileToggle={false}
        onClose={() => setSigModalMode(null)}
        onSaved={(nextSig) => {
          setProfileSig(nextSig);
          setPreparedSig(nextSig);
        }}
      />
    </div>
  );
}
