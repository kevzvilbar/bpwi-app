'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { ACTIVITY_BY_ID, type DailyActivityRow, type JobOrderRow } from '@/lib/activity-types';
import { formatTaggedGpsPosition } from '@/lib/gps-accuracy';
import { isMissingSignatureSchemaError } from '@/lib/signature-utils';
import {
  computeLeakVolumeLoss,
  hydrateLeakLossDetails,
} from '@/lib/leak-volume-loss';
import { hydrateFlushingSummaryFromDetails } from '@/lib/flushing-volume';
import {
  evaluateGensetDurationGuidance,
  evaluateGensetHealth,
  hasGensetChecklistDetails,
  hydrateGensetMonitoringDetails,
} from '@/lib/genset-monitoring';
import {
  formatActivityParameterRows,
  resolveActivityVerifier,
  type ActivityProfileLookup,
} from '@/lib/activity-report-parameters';
import { buildPrintDocumentTitle } from '@/lib/print-document';
import PrintableDocumentShell from '@/components/PrintableDocumentShell';
import WellPulloutReportSheet from '@/components/WellPulloutReportSheet';
import TankCleaningReportSheet from '@/components/TankCleaningReportSheet';
import LeakVolumeLossReportSheet from '@/components/LeakVolumeLossReportSheet';
import FlushingVolumeReportSheet from '@/components/FlushingVolumeReportSheet';
import MeterTestCertificateSheet from '@/components/print/MeterTestCertificateSheet';
import StandardActivitySheet from '@/components/print/StandardActivitySheet';
import PumpFrequencyTimeline from '@/components/print/PumpFrequencyTimeline';
import { resolvePumpVfdConfig } from '@/lib/pump-vfd';
import { addIsoDays } from '@/lib/date';
import { buildPumpFreqTimeline, type PumpFreqSource } from '@/lib/pump-freq-timeline';

const PUMP_TIMELINE_DAYS = 7;

type LookupOp = { id: string; full_name: string; position: string | null };
type LookupArea = { id: string; code: string; name: string | null };
type LookupShift = { id: string; code: string; description?: string | null };

export default function PrintableActivityReport(p: {
  mode: 'activity' | 'meter_test' | 'well_pull_out' | 'tank_cleaning' | 'leak_volume_loss' | 'flushing_volume';
  orgName: string;
  activity?: DailyActivityRow | null;
  jobOrder?: JobOrderRow | null;
  operators: LookupOp[];
  profiles?: ActivityProfileLookup[];
  areas: LookupArea[];
  shifts: LookupShift[];
  onClose: () => void;
}) {
  const [sheetView, setSheetView] = useState<'form' | 'standard'>('form');
  const [fetchedSig, setFetchedSig] = useState<{ id: string; data: string | null } | null>(null);
  const [fetchedActSigs, setFetchedActSigs] = useState<{
    id: string;
    prepared: string | null;
    verified: string | null;
  } | null>(null);
  const [fetchedJoSigs, setFetchedJoSigs] = useState<{
    id: string;
    prepared: string | null;
    verified: string | null;
  } | null>(null);
  const [pumpHistory, setPumpHistory] = useState<{ id: string; rows: PumpFreqSource[] } | null>(null);
  const [fetchedVerifier, setFetchedVerifier] = useState<ActivityProfileLookup | null>(null);
  const actId = p.activity?.id ?? '';
  const joId = p.jobOrder?.id ?? '';
  const actType = p.activity?.activity_type;
  const actSignatureProp = p.activity?.signature_data;
  const actPreparedProp = p.activity?.prepared_signature_data;
  const actVerifiedProp = p.activity?.verified_signature_data;
  const joPreparedProp = p.jobOrder?.prepared_signature_data;
  const joVerifiedProp = p.jobOrder?.verified_signature_data;
  const verifiedById = p.activity?.status === 'verified' ? (p.activity.verified_by ?? '') : '';
  const hasVerifierInProps = Boolean(
    verifiedById && (p.profiles ?? []).some((u) => u.id === verifiedById && u.full_name?.trim()),
  );

  useEffect(() => {
    const preferForm =
      p.mode === 'leak_volume_loss' ||
      p.mode === 'flushing_volume' ||
      p.mode === 'well_pull_out' ||
      p.mode === 'tank_cleaning' ||
      actType === 'well_pull_out' ||
      actType === 'tank_cleaning';
    setSheetView(preferForm ? 'form' : 'standard');
  }, [p.mode, actId, actType]);

  useEffect(() => {
    const needWitness = (p.mode === 'meter_test' || actType === 'meter_test') && actSignatureProp === undefined;
    const needStamped = actPreparedProp === undefined || actVerifiedProp === undefined;
    if (!actId || (!needWitness && !needStamped)) {
      return;
    }
    let active = true;
    const sb = supabaseBrowser();
    void (async () => {
      let res = await sb
        .from('daily_activities')
        .select('signature_data, prepared_signature_data, verified_signature_data')
        .eq('id', actId)
        .maybeSingle();
      if (res.error && isMissingSignatureSchemaError(res.error)) {
        res = (await sb
          .from('daily_activities')
          .select('signature_data')
          .eq('id', actId)
          .maybeSingle()) as unknown as typeof res;
      }
      if (!active) return;
      const row = res.data as Record<string, unknown> | null;
      setFetchedSig({ id: actId, data: (row?.signature_data as string | null | undefined) ?? null });
      setFetchedActSigs({
        id: actId,
        prepared: (row?.prepared_signature_data as string | null | undefined) ?? null,
        verified: (row?.verified_signature_data as string | null | undefined) ?? null,
      });
    })();
    return () => {
      active = false;
    };
  }, [actId, p.mode, actType, actSignatureProp, actPreparedProp, actVerifiedProp]);

  useEffect(() => {
    if (actId || !joId || (joPreparedProp !== undefined && joVerifiedProp !== undefined)) {
      return;
    }
    let active = true;
    void supabaseBrowser()
      .from('job_orders')
      .select('prepared_signature_data, verified_signature_data')
      .eq('id', joId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active || error) return;
        const row = data as Record<string, unknown> | null;
        setFetchedJoSigs({
          id: joId,
          prepared: (row?.prepared_signature_data as string | null | undefined) ?? null,
          verified: (row?.verified_signature_data as string | null | undefined) ?? null,
        });
      });
    return () => {
      active = false;
    };
  }, [actId, joId, joPreparedProp, joVerifiedProp]);

  const pumpSite = p.activity?.site_or_well ?? null;
  const pumpDate = p.activity?.activity_date ?? '';
  const pumpVfdFields = actType === 'pump_monitoring' ? resolvePumpVfdConfig(pumpSite).fields : [];
  const pumpHistoryNeeded = pumpVfdFields.length > 0 && Boolean(pumpSite) && Boolean(pumpDate);

  useEffect(() => {
    if (!pumpHistoryNeeded || !pumpSite) return;
    let active = true;
    void (async () => {
      try {
        const { data, error } = await supabaseBrowser()
          .from('daily_activities')
          .select('id, started_at, created_at, details')
          .eq('activity_type', 'pump_monitoring')
          .eq('site_or_well', pumpSite)
          .gte('activity_date', addIsoDays(pumpDate, -PUMP_TIMELINE_DAYS))
          .lte('activity_date', pumpDate)
          .order('created_at', { ascending: true })
          .limit(300);
        if (!active || error || !data) return;
        const rows = (data as unknown as Array<{ id: string; started_at: string | null; created_at: string; details: Record<string, unknown> | null }>).map(
          (r) => ({ id: r.id, at: r.started_at ?? r.created_at, details: r.details }),
        );
        setPumpHistory({ id: actId, rows });
      } catch {
        // History is optional; the report still prints without it.
      }
    })();
    return () => {
      active = false;
    };
  }, [pumpHistoryNeeded, pumpSite, pumpDate, actId]);

  useEffect(() => {
    if (!verifiedById || hasVerifierInProps) return;
    let active = true;
    void supabaseBrowser()
      .from('user_profiles')
      .select('id, full_name, job_title, role')
      .eq('id', verifiedById)
      .maybeSingle()
      .then(({ data }) => {
        if (!active || !data) return;
        setFetchedVerifier(data as unknown as ActivityProfileLookup);
      });
    return () => {
      active = false;
    };
  }, [verifiedById, hasVerifierInProps]);

  if (!p.activity && !p.jobOrder) return null;

  const opBy = new Map(p.operators.map((o) => [o.id, o]));
  const areaBy = new Map(p.areas.map((a) => [a.id, a]));
  const shiftBy = new Map(p.shifts.map((s) => [s.id, s]));
  const profileById = new Map<string, ActivityProfileLookup>();
  if (fetchedVerifier) profileById.set(fetchedVerifier.id, fetchedVerifier);
  for (const prof of p.profiles ?? []) {
    profileById.set(prof.id, prof);
  }

  const act = p.activity ?? null;
  const jo = p.jobOrder ?? null;
  const det: Record<string, unknown> = act?.details ?? {};

  const areaObj =
    (act?.area_code_id ? areaBy.get(act.area_code_id) : undefined) ??
    (jo?.area_code_id ? areaBy.get(jo.area_code_id) : undefined);
  const shiftObj = act?.shift_type_id ? shiftBy.get(act.shift_type_id) : undefined;
  const leadOp = act?.lead_operator_id ? opBy.get(act.lead_operator_id) : undefined;
  const crewOpObjects = (act?.crew_operator_ids ?? jo?.assigned_operator_ids ?? [])
    .map((id) => opBy.get(id))
    .filter((o): o is LookupOp => Boolean(o));
  const crewOps = crewOpObjects.map((o) => o.full_name);

  const actDef = act ? ACTIVITY_BY_ID[act.activity_type] : jo?.activity_type ? ACTIVITY_BY_ID[jo.activity_type] : undefined;
  const refCode = jo?.jo_number ?? (act ? `ACT-${act.id.slice(0, 8).toUpperCase()}` : 'REPORT');
  const isPulloutEligible = act?.activity_type === 'well_pull_out';
  const isTankCleaningEligible = act?.activity_type === 'tank_cleaning';
  const isLeakRepairEligible = act?.activity_type === 'leak_repair';
  const isFlushingEligible = act?.activity_type === 'flushing';
  const showPulloutSheet = Boolean(act && (p.mode === 'well_pull_out' || isPulloutEligible) && sheetView === 'form');
  const showTankCleaningSheet = Boolean(act && (p.mode === 'tank_cleaning' || isTankCleaningEligible) && sheetView === 'form');
  const showLeakVolumeSheet = Boolean(act && (p.mode === 'leak_volume_loss' || (isLeakRepairEligible && sheetView === 'form')));
  const showFlushingVolumeSheet = Boolean(act && (p.mode === 'flushing_volume' || (isFlushingEligible && sheetView === 'form')));

  const areaLabel = areaObj ? `${areaObj.code}${areaObj.name ? ` · ${areaObj.name}` : ''}` : '';
  const gpsInfo = act ? formatTaggedGpsPosition(act.gps_lat, act.gps_lng, det) : null;
  const leakLossState = isLeakRepairEligible && act ? hydrateLeakLossDetails(det) : null;
  const leakLossCalc = leakLossState ? computeLeakVolumeLoss(leakLossState) : null;
  const flushingSummary = isFlushingEligible && act ? hydrateFlushingSummaryFromDetails(det) : null;
  const isGensetMonitoringEligible = act?.activity_type === 'genset_monitoring';
  const gensetChecklist =
    isGensetMonitoringEligible && act && hasGensetChecklistDetails(det)
      ? hydrateGensetMonitoringDetails(det)
      : null;
  const gensetHealth = gensetChecklist ? evaluateGensetHealth(gensetChecklist) : null;
  const gensetGuidance = gensetChecklist
    ? evaluateGensetDurationGuidance(gensetChecklist.runMode, gensetChecklist.runDurationMin, gensetChecklist.unitFuelType)
    : null;
  const verifier = resolveActivityVerifier(act, profileById);
  const preparedSignatureUrl = act
    ? (act.prepared_signature_data ?? (fetchedActSigs?.id === act.id ? fetchedActSigs?.prepared ?? null : null))
    : (jo?.prepared_signature_data ?? (fetchedJoSigs?.id === jo?.id ? fetchedJoSigs?.prepared ?? null : null));
  const verifiedSignatureUrl = act
    ? act.status === 'verified'
      ? (act.verified_signature_data ?? (fetchedActSigs?.id === act.id ? fetchedActSigs?.verified ?? null : null))
      : null
    : jo?.status === 'completed'
      ? (jo.verified_signature_data ?? (fetchedJoSigs?.id === jo?.id ? fetchedJoSigs?.verified ?? null : null))
      : null;
  const telemetryEntries = act
    ? formatActivityParameterRows(act.activity_type, det, {
        skipGensetChecklist: Boolean(gensetChecklist),
      })
    : [];

  const pumpTimeline =
    act && pumpHistoryNeeded && pumpHistory?.id === act.id
      ? buildPumpFreqTimeline(pumpHistory.rows, pumpVfdFields.map((f) => ({ key: f.key, label: f.label.replace(/ Set Freq\. \(Hz\)$/, '') })))
      : null;
  const pumpTimelineNode =
    act && pumpTimeline?.range ? (
      <PumpFrequencyTimeline
        timeline={pumpTimeline}
        currentActivityId={act.id}
        windowLabel={`${act.site_or_well} · last ${PUMP_TIMELINE_DAYS} days`}
      />
    ) : null;

  const previewTitle =
    p.mode === 'meter_test'
      ? 'Meter Volumetric Test Certificate Preview'
      : showPulloutSheet
        ? 'Deepwell Pull-Out & Installation Accomplishment Report'
        : showTankCleaningSheet
          ? 'Tank Cleaning & Sanitation Accomplishment Report'
          : showLeakVolumeSheet
            ? 'Computation of Volume Loss & Materials Preview'
            : showFlushingVolumeSheet
              ? 'Computation of Flushing Volume Preview'
              : 'Field Operations / Job Order Report Preview';

  const docSlug =
    p.mode === 'meter_test'
      ? 'Meter_Test'
      : showPulloutSheet
        ? 'Well_Pullout'
        : showTankCleaningSheet
          ? 'Tank_Cleaning'
          : showLeakVolumeSheet
            ? 'Leak_Volume_Loss'
            : showFlushingVolumeSheet
              ? 'Flushing_Volume'
              : 'Activity_Report';

  const documentTitle = buildPrintDocumentTitle([
    'BPWI',
    docSlug,
    refCode,
    act?.activity_date ?? jo?.created_at?.slice(0, 10),
  ]);

  const pagePreset = showPulloutSheet
    ? 'legal-portrait'
    : showTankCleaningSheet
      ? 'letter-portrait'
      : 'a4-portrait';

  const sheetToggle =
    isPulloutEligible || isTankCleaningEligible || isLeakRepairEligible || isFlushingEligible ? (
      <div className="row-wrap" style={{ gap: 6 }}>
        <button
          type="button"
          className={sheetView === 'form' ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
          onClick={() => setSheetView('form')}
        >
          {isTankCleaningEligible
            ? 'Official Tank Cleaning Report'
            : isLeakRepairEligible
              ? 'Computation of Volume Loss'
              : isFlushingEligible
                ? 'Computation of Flushing Volume'
                : 'Official Deepwell Pull-Out Form'}
        </button>
        <button
          type="button"
          className={sheetView === 'standard' ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
          onClick={() => setSheetView('standard')}
        >
          Standard Activity Sheet
        </button>
      </div>
    ) : undefined;

  return (
    <PrintableDocumentShell
      ariaLabel="Printable Field Operations Report"
      previewTitle={previewTitle}
      documentTitle={documentTitle}
      pagePreset={pagePreset}
      maxWidth={showPulloutSheet ? 900 : 820}
      compactPrint={showPulloutSheet}
      isSample={Boolean(act?.is_sample || jo?.is_sample)}
      headerExtra={sheetToggle}
      onClose={p.onClose}
    >
      {showPulloutSheet && act ? (
        <WellPulloutReportSheet
          activity={act}
          orgName={p.orgName}
          areaLabel={areaLabel}
          leadOpName={leadOp?.full_name ?? ''}
          crewNames={crewOps}
          verifiedByName={verifier?.name ?? null}
          verifiedByTitle={verifier?.title ?? null}
          verifiedAt={verifier?.reviewedAt ?? null}
          preparedSignatureUrl={preparedSignatureUrl}
          verifiedSignatureUrl={verifiedSignatureUrl}
        />
      ) : showTankCleaningSheet && act ? (
        <TankCleaningReportSheet
          activity={act}
          orgName={p.orgName}
          areaLabel={areaLabel}
          leadOp={leadOp ?? null}
          crewOps={crewOpObjects}
          verifiedByName={verifier?.name ?? null}
          verifiedByTitle={verifier?.title ?? null}
          verifiedAt={verifier?.reviewedAt ?? null}
          preparedSignatureUrl={preparedSignatureUrl}
          verifiedSignatureUrl={verifiedSignatureUrl}
        />
      ) : showLeakVolumeSheet && act ? (
        <LeakVolumeLossReportSheet
          activity={act}
          orgName={p.orgName}
          areaLabel={areaLabel}
          leadOpName={leadOp?.full_name ?? ''}
          crewNames={crewOps}
          verifiedByName={verifier?.name ?? null}
          verifiedByTitle={verifier?.title ?? null}
          verifiedAt={verifier?.reviewedAt ?? null}
          preparedSignatureUrl={preparedSignatureUrl}
          verifiedSignatureUrl={verifiedSignatureUrl}
        />
      ) : showFlushingVolumeSheet && act ? (
        <FlushingVolumeReportSheet
          activity={act}
          orgName={p.orgName}
          areaLabel={areaLabel}
          leadOpName={leadOp?.full_name ?? ''}
          crewNames={crewOps}
          verifiedByName={verifier?.name ?? null}
          verifiedByTitle={verifier?.title ?? null}
          verifiedAt={verifier?.reviewedAt ?? null}
          preparedSignatureUrl={preparedSignatureUrl}
          verifiedSignatureUrl={verifiedSignatureUrl}
        />
      ) : p.mode === 'meter_test' ? (
        <MeterTestCertificateSheet
          orgName={p.orgName}
          refCode={refCode}
          activity={act}
          jobOrder={jo}
          areaObj={areaObj}
          leadOp={leadOp}
          verifier={verifier}
          gpsInfo={gpsInfo}
          fetchedSig={fetchedSig}
          preparedSignatureUrl={preparedSignatureUrl}
          verifiedSignatureUrl={verifiedSignatureUrl}
        />
      ) : (
        <StandardActivitySheet
          orgName={p.orgName}
          refCode={refCode}
          activity={act}
          jobOrder={jo}
          actDef={actDef}
          areaObj={areaObj}
          shiftObj={shiftObj}
          leadOp={leadOp}
          crewOps={crewOps}
          verifier={verifier}
          gpsInfo={gpsInfo}
          isLeakRepairEligible={isLeakRepairEligible}
          leakLossState={leakLossState}
          leakLossCalc={leakLossCalc}
          isFlushingEligible={isFlushingEligible}
          flushingSummary={flushingSummary}
          gensetChecklist={gensetChecklist}
          gensetHealth={gensetHealth}
          gensetGuidance={gensetGuidance}
          telemetryEntries={telemetryEntries}
          pumpTimeline={pumpTimelineNode}
          preparedSignatureUrl={preparedSignatureUrl}
          verifiedSignatureUrl={verifiedSignatureUrl}
        />
      )}
    </PrintableDocumentShell>
  );
}
