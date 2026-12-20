'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { enqueueOfflineReport } from '@/lib/offline-queue';
import { newClientId } from '@/lib/offline-sync-core';
import { getErrorMessage, isNetworkErrorMessage } from '@/lib/error-utils';
import { buildReportEntriesFromSources, type AccomplishmentEntry, type AccomplishmentReportRow } from '@/lib/accomplishment-form';
import {
  buildShiftReportWindow,
  describeShiftWindowSummary,
  findMatchingUserReport,
  type OperatorShiftAssignmentInput,
} from '@/lib/accomplishment-shift-window';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import { NAV_TAB_SYNC_EVENT, resolveReportsTab, type ReportsTabId } from '@/lib/navigation';
import { resolveDeepLinkInboxState } from '@/lib/accomplishment-compliance';
import {
  applyReportSigCache,
  buildAccomplishmentSavePayload,
  computeInitialAccomplishmentEntries,
  emptyEntry,
  filterCleanAccomplishmentEntries,
  mergeActivitiesIntoEntries,
  resolvePreferredShiftForDate,
  type AccomplishmentReportsProps,
} from './accomplishment-types';
import { guardReportLogs, useLinkedLogs, useRefreshEntriesFromLogs } from './useLinkedLogs';
import { useMissingReportSignatures } from './useMissingReportSignatures';
import {
  ensureAssignmentsAroundDate,
  fetchScopedSourcesForWindow,
  persistAccomplishmentReport,
  persistAccomplishmentReview,
} from './accomplishment-api';

export function useAccomplishmentReports(p: AccomplishmentReportsProps) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const areaCodeById = useMemo(() => new Map(p.areas.map((a) => [a.id, a.code])), [p.areas]);
  const opById = useMemo(() => new Map(p.operators.map((o) => [o.id, o])), [p.operators]);
  const headById = useMemo(() => new Map(p.heads.map((h) => [h.id, h])), [p.heads]);
  const shiftsById = useMemo(() => new Map(p.shifts.map((s) => [s.id, s])), [p.shifts]);

  const canSubmitRealReport = p.userRole === 'admin' || p.userRole === 'operator';
  const sampleOnlyReport = !canSubmitRealReport && Boolean(p.canLogSample);
  const canSubmitReport = canSubmitRealReport || sampleOnlyReport;
  const canReviewRole = p.userRole === 'admin' || p.userRole === 'manager';

  const myOp = p.operatorId ? opById.get(p.operatorId) : undefined;
  const defaultHeadId = myOp?.department_head_id ?? p.heads[0]?.id ?? '';

  const initialDate = p.initialDefaultDate ?? p.today;
  const initialMatchingReport = findMatchingUserReport(p.initialReports, {
    reportDate: initialDate,
    shiftTypeId: p.initialDefaultShiftId ?? '',
    userId: p.userId,
    operatorId: p.operatorId,
  });
  const initialShiftId = initialMatchingReport?.shift_type_id ?? p.initialDefaultShiftId ?? '';

  const [reports, setReports] = useState<AccomplishmentReportRow[]>(p.initialReports);
  const [reportDate, setReportDate] = useState<string>(initialDate);
  const [shiftTypeId, setShiftTypeId] = useState<string>(initialShiftId);
  const [autoShiftHint, setAutoShiftHint] = useState<string | null>(p.initialAutoDetectedReason ?? null);

  const assignmentsByDateRef = useRef<Map<string, OperatorShiftAssignmentInput>>(
    new Map((p.initialAssignments ?? []).map((a) => [a.schedule_date, a])),
  );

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

  const defaultInboxScope: 'mine' | 'org' = p.userRole === 'manager' ? 'mine' : 'org';
  const deepLinkedReport = p.initialSelectedReportId
    ? p.initialReports.find((r) => r.id === p.initialSelectedReportId) ?? null
    : null;
  const initialInboxState = deepLinkedReport
    ? resolveDeepLinkInboxState(deepLinkedReport, p.userId, defaultInboxScope)
    : { inboxFilter: 'pending' as const, inboxScope: defaultInboxScope };
  const [inboxFilter, setInboxFilter] = useState<'pending' | 'checked' | 'all'>(initialInboxState.inboxFilter);
  const [inboxScope, setInboxScope] = useState<'mine' | 'org'>(initialInboxState.inboxScope);

  const activeShift = shiftTypeId ? shiftsById.get(shiftTypeId) ?? null : null;
  const activeWindow = useMemo(
    () => buildShiftReportWindow(reportDate, activeShift),
    [reportDate, activeShift],
  );

  const existingForDate = useMemo(
    () =>
      findMatchingUserReport(reports, {
        reportDate,
        shiftTypeId,
        userId: p.userId,
        operatorId: p.operatorId,
      }),
    [reports, reportDate, shiftTypeId, p.userId, p.operatorId],
  );

  const [editingId, setEditingId] = useState<string | null>(initialMatchingReport?.id ?? null);
  const [entries, setEntries] = useState<AccomplishmentEntry[]>(() =>
    computeInitialAccomplishmentEntries({
      initialDate,
      initialShiftId,
      initialMatchingReport,
      initialReports: p.initialReports,
      initialAssignments: p.initialAssignments ?? [],
      initialActivities: p.initialActivities,
      initialPaviaReadings: p.initialPaviaReadings ?? [],
      userId: p.userId,
      operatorId: p.operatorId,
      shiftsById,
      areaCodeById,
    }),
  );

  const [assignedHeadId, setAssignedHeadId] = useState<string>(initialMatchingReport?.assigned_head_id ?? defaultHeadId);
  const [preparedName, setPreparedName] = useState<string>(initialMatchingReport?.prepared_by_name || myOp?.full_name || p.userName);
  const [preparedTitle, setPreparedTitle] = useState<string>(
    initialMatchingReport?.prepared_by_title || myOp?.position || p.userJobTitle || 'Project & Maintenance Staff',
  );
  const [summaryNotes, setSummaryNotes] = useState<string>(initialMatchingReport?.summary_notes ?? '');
  const [selectedInboxId, setSelectedInboxId] = useState<string | null>(deepLinkedReport?.id ?? null);
  const [headRemarksInput, setHeadRemarksInput] = useState<string>(deepLinkedReport?.head_remarks ?? '');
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

  const [isSample, setIsSample] = useState<boolean>(sampleOnlyReport ? true : Boolean(existingForDate?.is_sample));
  const [busy, setBusy] = useState<boolean>(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    p.error ? { kind: 'err', text: p.error } : null,
  );
  const newReportRef = useRef<{ key: string; id: string } | null>(null);

  function loadAssignments(targetDate: string) {
    return ensureAssignmentsAroundDate(sb, {
      orgId: p.orgId,
      operatorId: p.operatorId,
      targetDate,
      cache: assignmentsByDateRef.current,
    });
  }

  function loadWindowSources(opts: {
    targetDate: string;
    targetShiftId: string;
    excludeReportId: string | null;
    assignments: readonly OperatorShiftAssignmentInput[];
  }) {
    return fetchScopedSourcesForWindow(sb, {
      orgId: p.orgId,
      userId: p.userId,
      operatorId: p.operatorId,
      reports,
      shiftsById,
      ...opts,
    });
  }

  async function fetchAndSyncActivitiesForWindow(
    targetDate: string,
    targetShiftId: string,
    baseEntries: AccomplishmentEntry[],
    isEditable: boolean,
    excludeReportId: string | null,
    assignments: readonly OperatorShiftAssignmentInput[],
  ) {
    if (!isEditable) return;
    const res = await loadWindowSources({ targetDate, targetShiftId, excludeReportId, assignments });
    if (res.activities.length || res.paviaReadings.length) {
      setEntries((prev) => mergeActivitiesIntoEntries(prev.length ? prev : baseEntries, res.activities, areaCodeById, res.paviaReadings));
    }
    if (res.warnings.length) {
      setMsg({ kind: 'err', text: `Partial sync warning (${res.warnings.join(' · ')}). Some logged rows may be missing.` });
    }
  }

  function applyFoundReport(found: AccomplishmentReportRow) {
    const base = found.entries.length ? found.entries : [emptyEntry(0)];
    setEditingId(found.id);
    setIsSample(Boolean(found.is_sample));
    setEntries(base);
    setAssignedHeadId(found.assigned_head_id ?? defaultHeadId);
    setPreparedName(found.prepared_by_name || myOp?.full_name || p.userName);
    setPreparedTitle(found.prepared_by_title || myOp?.position || p.userJobTitle || 'Project & Maintenance Staff');
    setPreparedSig(found.prepared_signature_data ?? reportSigCache[found.id]?.prepared ?? profileSig ?? null);
    setSummaryNotes(found.summary_notes ?? '');
    return base;
  }

  async function loadReportContextIntoEditor(nextDate: string, preferredShiftId?: string | null) {
    setReportDate(nextDate);
    setMsg(null);
    const assignments = await loadAssignments(nextDate);

    const { resolvedShiftId, autoShiftHint: nextHint } = resolvePreferredShiftForDate({
      nextDate, preferredShiftId, assignments, shiftsById, reports, userId: p.userId, operatorId: p.operatorId,
    });
    setAutoShiftHint(nextHint);
    setShiftTypeId(resolvedShiftId);
    const found = findMatchingUserReport(reports, {
      reportDate: nextDate, shiftTypeId: resolvedShiftId, userId: p.userId, operatorId: p.operatorId,
    });

    if (found) {
      const base = applyFoundReport(found);
      if (found.status === 'draft' || found.status === 'returned') {
        await fetchAndSyncActivitiesForWindow(nextDate, resolvedShiftId, base, true, found.id, assignments);
      }
    } else {
      setEditingId(null);
      setIsSample(sampleOnlyReport);
      setEntries([emptyEntry(0)]);
      setAssignedHeadId(defaultHeadId);
      setPreparedName(myOp?.full_name || p.userName);
      setPreparedTitle(myOp?.position || p.userJobTitle || 'Project & Maintenance Staff');
      setPreparedSig(profileSig ?? null);
      setSummaryNotes('');
      await fetchAndSyncActivitiesForWindow(nextDate, resolvedShiftId, [emptyEntry(0)], true, null, assignments);
    }
  }

  async function handleShiftChange(nextShiftId: string) {
    setShiftTypeId(nextShiftId);
    setAutoShiftHint(null);
    setMsg(null);
    const assignments = await loadAssignments(reportDate);
    const found = findMatchingUserReport(reports, {
      reportDate, shiftTypeId: nextShiftId, userId: p.userId, operatorId: p.operatorId,
    });

    if (found) {
      const base = applyFoundReport(found);
      if (found.status === 'draft' || found.status === 'returned') {
        await fetchAndSyncActivitiesForWindow(reportDate, nextShiftId, base, true, found.id, assignments);
      }
      return;
    }

    const manualOnly = !editingId
      ? entries.filter((e) => !e.source_activity_id && (e.location_project.trim() || e.remarks.trim() || e.time_started.trim()))
      : [];
    setEditingId(null);
    setIsSample(sampleOnlyReport);
    const res = await loadWindowSources({
      targetDate: reportDate, targetShiftId: nextShiftId, excludeReportId: null, assignments,
    });
    const mapped = buildReportEntriesFromSources({ activities: res.activities, paviaReadings: res.paviaReadings, areaCodeById });
    const combined = [...mapped, ...manualOnly];
    setEntries(combined.length ? combined : [emptyEntry(0)]);
    if (res.warnings.length) {
      setMsg({ kind: 'err', text: `Partial sync warning (${res.warnings.join(' · ')}). Some logged rows may be missing.` });
    }
  }

  async function pullActivitiesForDate() {
    setBusy(true);
    setMsg(null);
    const assignments = await loadAssignments(reportDate);
    const res = await loadWindowSources({
      targetDate: reportDate, targetShiftId: shiftTypeId, excludeReportId: editingId, assignments,
    });
    setBusy(false);

    if (res.hadFatalActivityError && !res.paviaReadings.length) {
      setMsg({ kind: 'err', text: res.warnings.join(' · ') });
      return;
    }
    const mapped = buildReportEntriesFromSources({ activities: res.activities, paviaReadings: res.paviaReadings, areaCodeById });
    const windowSummary = describeShiftWindowSummary(activeWindow);
    if (!mapped.length) {
      setMsg({
        kind: 'err',
        text: res.warnings.length
          ? `Could not load all activity sources (${res.warnings.join(' · ')}). No rows found for ${windowSummary}.`
          : `No logged activities found for ${windowSummary}. You can add rows manually below.`,
      });
      return;
    }
    setEntries(mapped);
    if (res.warnings.length) {
      setMsg({ kind: 'err', text: `Loaded ${mapped.length} row${mapped.length === 1 ? '' : 's'}, but encountered an error (${res.warnings.join(' · ')}). Some rows may be missing.` });
      return;
    }
    setMsg({ kind: 'ok', text: `Loaded ${mapped.length} logged activit${mapped.length === 1 ? 'y' : 'ies'} for ${windowSummary}.` });
  }

  function updateEntry(idx: number, patch: Partial<AccomplishmentEntry>) {
    setEntries((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  }

  function toggleSample(next: boolean) {
    setIsSample(next);
    const matching = findMatchingUserReport(reports, {
      reportDate, shiftTypeId, userId: p.userId, operatorId: p.operatorId, isSample: next,
    });
    setEditingId(matching?.id ?? null);
  }

  async function saveReport(targetStatus: 'draft' | 'submitted') {
    if (targetStatus === 'submitted' && !assignedHeadId) {
      setMsg({ kind: 'err', text: 'Please select an Assigned Department Head before sending.' });
      return;
    }
    const cleanEntries = filterCleanAccomplishmentEntries(entries);
    const payloadIsSample = sampleOnlyReport || (p.canLogSample && isSample);
    if (targetStatus === 'submitted' && !cleanEntries.length) {
      setMsg({ kind: 'err', text: 'Add at least one accomplishment row before sending.' });
      return;
    }

    const logBlock = targetStatus === 'submitted' && !payloadIsSample ? await guardReportLogs(sb, p.orgId, cleanEntries, 'submit') : null;
    if (logBlock) { setMsg({ kind: 'err', text: logBlock }); return; }
    setBusy(true);
    setMsg(null);
    const payload = buildAccomplishmentSavePayload({
      orgId: p.orgId, reportDate, shiftTypeId, operatorId: p.operatorId, userId: p.userId,
      userName: p.userName, assignedHeadId, preparedName, preparedTitle, preparedSig,
      targetStatus, cleanEntries, summaryNotes,
      isSample: sampleOnlyReport ? true : (p.canLogSample ? isSample : false),
    });

    const expectedUpdatedAt = editingId ? (existingForDate?.updated_at ?? null) : null;
    const newReportKey = `${reportDate}|${shiftTypeId}|${payload.is_sample}`;
    if (!editingId && newReportRef.current?.key !== newReportKey) {
      newReportRef.current = { key: newReportKey, id: newClientId() };
    }
    const newReportId = editingId ? null : (newReportRef.current?.id ?? null);
    const queueReport = async () => {
      await enqueueOfflineReport(editingId, newReportId ? { ...payload, id: newReportId } : payload, p.userId, { expectedUpdatedAt });
      newReportRef.current = null;
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await queueReport();
      setBusy(false);
      setMsg({ kind: 'ok', text: 'Offline detected — report queued on this device and will auto-send when signal returns.' });
      return;
    }

    try {
      const { data: saved, errorMessage, duplicateOf } = await persistAccomplishmentReport(sb, { editingId, newReportId, payload });
      setBusy(false);
      if (!saved && duplicateOf) {
        newReportRef.current = null; setEditingId(duplicateOf.id); // report already exists for this date + shift: open it
        setReports((prev) => [duplicateOf, ...prev.filter((r) => r.id !== duplicateOf.id)]); setMsg({ kind: 'err', text: errorMessage ?? '' });
        return;
      }
      if (!saved) {
        const errText = errorMessage ?? 'Failed to save report.';
        if (isNetworkErrorMessage(errText)) {
          await queueReport();
          setMsg({ kind: 'ok', text: 'Weak signal — report saved offline and will auto-sync when connection returns.' });
          return;
        }
        setMsg({ kind: 'err', text: errText });
        return;
      }
      newReportRef.current = null;
      setEditingId(saved.id);
      if (saved.prepared_signature_data !== undefined || saved.checked_signature_data !== undefined) {
        setReportSigCache((prev) => ({
          ...prev,
          [saved.id]: { prepared: saved.prepared_signature_data ?? null, checked: saved.checked_signature_data ?? null },
        }));
        if (saved.prepared_signature_data !== undefined) setPreparedSig(saved.prepared_signature_data ?? null);
      }
      setReports((prev) => {
        const idx = prev.findIndex((r) => r.id === saved.id);
        return idx >= 0 ? prev.map((r) => (r.id === saved.id ? saved : r)) : [saved, ...prev];
      });
      setMsg({
        kind: 'ok',
        text: targetStatus === 'submitted'
          ? `Report sent to ${headById.get(assignedHeadId)?.full_name ?? 'Assigned Head'}.`
          : 'Draft saved.',
      });
    } catch (err: unknown) {
      const errText = getErrorMessage(err, 'Failed to save report.');
      if (!navigator.onLine || isNetworkErrorMessage(errText)) {
        await queueReport();
        setBusy(false);
        setMsg({ kind: 'ok', text: 'Connection lost — report queued offline and will auto-sync when signal returns.' });
        return;
      }
      setBusy(false);
      setMsg({ kind: 'err', text: errText });
    }
  }

  async function reviewReport(report: AccomplishmentReportRow, nextStatus: 'checked' | 'returned') {
    const logBlock = nextStatus === 'checked' && !report.is_sample ? await guardReportLogs(sb, p.orgId, report.entries, 'approve') : null;
    if (logBlock) { setMsg({ kind: 'err', text: logBlock }); return; }
    setBusy(true);
    setMsg(null);
    const { data: updated, errorMessage } = await persistAccomplishmentReview(sb, {
      reportId: report.id, nextStatus, userId: p.userId, userName: p.userName,
      userJobTitle: p.userJobTitle, profileSig, headRemarksInput,
    });
    setBusy(false);
    if (!updated) {
      setMsg({ kind: 'err', text: errorMessage ?? 'Failed to update report.' });
      return;
    }
    setReportSigCache((prev) => ({
      ...prev,
      [updated.id]: {
        prepared: updated.prepared_signature_data ?? prev[updated.id]?.prepared ?? null,
        checked: updated.checked_signature_data ?? null,
      },
    }));
    setReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    setMsg({ kind: 'ok', text: nextStatus === 'checked' ? 'Report checked and approved.' : 'Report returned for revision.' });
  }

  const scopedReports = useMemo(
    () => (inboxScope === 'mine' ? reports.filter((r) => r.assigned_head_id === p.userId) : reports),
    [reports, inboxScope, p.userId],
  );
  const inboxReports = useMemo(
    () => scopedReports.filter((r) => (inboxFilter === 'pending' ? r.status === 'submitted' : inboxFilter === 'checked' ? r.status === 'checked' : r.status !== 'draft')),
    [scopedReports, inboxFilter],
  );
  const pendingCount = useMemo(() => scopedReports.filter((r) => r.status === 'submitted').length, [scopedReports]);
  const rawSelectedInboxReport = useMemo(
    () => inboxReports.find((r) => r.id === selectedInboxId) ?? inboxReports[0] ?? null,
    [inboxReports, selectedInboxId],
  );
  const selectedInboxReport = useMemo(
    () => applyReportSigCache(rawSelectedInboxReport, reportSigCache),
    [rawSelectedInboxReport, reportSigCache],
  );
  const activeReportForMy = useMemo(
    () => applyReportSigCache(existingForDate, reportSigCache),
    [existingForDate, reportSigCache],
  );
  const isLocked = activeReportForMy?.status === 'checked';

  useMissingReportSignatures(sb, [existingForDate, rawSelectedInboxReport], reportSigCache, setReportSigCache);
  const editorLogs = useLinkedLogs(sb, p.orgId, entries, existingForDate?.updated_at);
  const inboxLogs = useLinkedLogs(sb, p.orgId, rawSelectedInboxReport?.entries ?? [], rawSelectedInboxReport?.updated_at);
  useRefreshEntriesFromLogs({
    sb, orgId: p.orgId, reportId: editingId, entries, areaCodeById, setEntries,
    editable: existingForDate?.status === 'draft' || existingForDate?.status === 'returned',
    onNotice: (text) => setMsg({ kind: 'ok', text }),
  });

  return {
    headById, shiftsById, canSubmitReport, sampleOnlyReport, canReviewRole,
    tab, setTab, handleTabChange, inboxFilter, setInboxFilter, inboxScope, setInboxScope,
    reportDate, shiftTypeId, activeShift, activeWindow, autoShiftHint,
    editingId, entries, setEntries, assignedHeadId, setAssignedHeadId,
    preparedName, setPreparedName, preparedTitle, setPreparedTitle,
    headRemarksInput, setHeadRemarksInput, showPreview, setShowPreview,
    bulkPrintOpen, setBulkPrintOpen, profileSig, setProfileSig, preparedSig, setPreparedSig,
    sigModalMode, setSigModalMode, isSample, busy, msg,
    inboxReports, pendingCount, selectedInboxReport, setSelectedInboxId, activeReportForMy, isLocked,
    loadReportContextIntoEditor, handleShiftChange, pullActivitiesForDate, updateEntry,
    toggleSample, saveReport, reviewReport, sb, reports, setReports, setMsg, editorLogs, inboxLogs,
  };
}
