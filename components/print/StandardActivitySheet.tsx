'use client';

import type { ACTIVITY_BY_ID, DailyActivityRow, JobOrderRow } from '@/lib/activity-types';
import type { ActivityParameterRow, resolveActivityVerifier } from '@/lib/activity-report-parameters';
import type { formatTaggedGpsPosition } from '@/lib/gps-accuracy';
import type { computeLeakVolumeLoss, hydrateLeakLossDetails } from '@/lib/leak-volume-loss';
import { formatFlushingMeterStatusLabel, type hydrateFlushingSummaryFromDetails } from '@/lib/flushing-volume';
import {
  formatGensetRunModeLabel,
  type evaluateGensetDurationGuidance,
  type evaluateGensetHealth,
  type hydrateGensetMonitoringDetails,
} from '@/lib/genset-monitoring';
import { computeJobOrderSlaStatus, formatSlaDurationLabel } from '@/lib/job-order-sla';
import {
  REPORT_TABLE_STYLE,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
} from '@/components/ReportSheetPrimitives';

type LookupOp = { id: string; full_name: string; position: string | null };
type LookupArea = { id: string; code: string; name: string | null };
type LookupShift = { id: string; code: string; description?: string | null };

interface StandardActivitySheetProps {
  orgName: string;
  refCode: string;
  activity: DailyActivityRow | null;
  jobOrder: JobOrderRow | null;
  actDef?: (typeof ACTIVITY_BY_ID)[string];
  areaObj?: LookupArea;
  shiftObj?: LookupShift;
  leadOp?: LookupOp;
  crewOps: string[];
  verifier: ReturnType<typeof resolveActivityVerifier>;
  gpsInfo: ReturnType<typeof formatTaggedGpsPosition>;
  isLeakRepairEligible: boolean;
  leakLossState: ReturnType<typeof hydrateLeakLossDetails> | null;
  leakLossCalc: ReturnType<typeof computeLeakVolumeLoss> | null;
  isFlushingEligible: boolean;
  flushingSummary: ReturnType<typeof hydrateFlushingSummaryFromDetails> | null;
  gensetChecklist: ReturnType<typeof hydrateGensetMonitoringDetails> | null;
  gensetHealth: ReturnType<typeof evaluateGensetHealth> | null;
  gensetGuidance: ReturnType<typeof evaluateGensetDurationGuidance> | null;
  telemetryEntries: ActivityParameterRow[];
}

const fmtTs = formatReportPrintedTs;

function calcTatHours(startIso?: string | null, endIso?: string | null) {
  if (!startIso || !endIso) return null;
  const s = new Date(startIso).getTime();
  const e = new Date(endIso).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return null;
  return `${((e - s) / (1000 * 60 * 60)).toFixed(1)} hrs`;
}

export default function StandardActivitySheet({
  orgName,
  refCode,
  activity: act,
  jobOrder: jo,
  actDef,
  areaObj,
  shiftObj,
  leadOp,
  crewOps,
  verifier,
  gpsInfo,
  isLeakRepairEligible,
  leakLossState,
  leakLossCalc,
  isFlushingEligible,
  flushingSummary,
  gensetChecklist,
  gensetHealth,
  gensetGuidance,
  telemetryEntries,
}: StandardActivitySheetProps) {
  const det: Record<string, unknown> = act?.details ?? {};
  const detStr = (k: string, fallback = ''): string => {
    const v = det[k];
    return typeof v === 'string' && v ? v : fallback;
  };

  return (
    <>
      <ReportLetterhead
        orgName={orgName}
        eyebrow={orgName || 'BP Waterworks, Inc.'}
        title="Field Activity & Job Order Report"
        refCode={refCode}
        dateLabel={`Date: ${act?.activity_date ?? (jo?.created_at ? jo.created_at.slice(0, 10) : 'N/A')}`}
        printedTs={fmtTs(new Date().toISOString())}
      />

      <div style={{ display: 'grid', gap: 16, fontSize: 12.5 }}>
        <div style={{ border: '1px solid #334155', padding: 12, background: '#f8fafc', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div><b>Activity / Job:</b> {actDef?.label ?? jo?.title ?? act?.activity_type}</div>
          <div><b>Status:</b> {(act?.status ?? jo?.status ?? 'submitted').toUpperCase()}</div>
          <div><b>Area / Station:</b> {areaObj ? `${areaObj.code}${areaObj.name ? ` · ${areaObj.name}` : ''}` : 'N/A'}</div>
          <div><b>Site / Well / Location:</b> {[act?.site_or_well ?? jo?.site_or_well, act?.block_lot ?? jo?.block_lot].filter(Boolean).join(' · ') || 'N/A'}</div>
          <div><b>Lead Operator:</b> {leadOp?.full_name ?? 'Unspecified'}</div>
          <div><b>Crew Tagged:</b> {crewOps.length > 0 ? crewOps.join(', ') : 'None'}</div>
          <div><b>Shift:</b> {shiftObj ? `${shiftObj.code}${shiftObj.description ? ` (${shiftObj.description})` : ''}` : 'N/A'}</div>
          <div><b>Turnaround Time:</b> {calcTatHours(jo?.created_at ?? act?.started_at, jo?.completed_at ?? act?.completed_at) ?? 'N/A'}</div>
          <div><b>Started / Created:</b> {fmtTs(jo?.created_at ?? act?.started_at ?? act?.created_at)}</div>
          <div><b>Completed:</b> {fmtTs(jo?.completed_at ?? act?.completed_at)}</div>
          {verifier && (
            <>
              <div>
                <b>Checked / Verified By:</b> {verifier.name}
                {verifier.title ? ` (${verifier.title})` : ''}
              </div>
              <div><b>Verified At:</b> {fmtTs(verifier.reviewedAt)}</div>
            </>
          )}
          {act && (
            <>
              <div>
                <b>GPS Position:</b>{' '}
                {gpsInfo ? (
                  <a href={gpsInfo.mapUrl} target="_blank" rel="noreferrer" style={{ color: '#0f172a', textDecoration: 'underline' }}>
                    {gpsInfo.coords}
                  </a>
                ) : (
                  'Not tagged'
                )}
              </div>
              <div><b>GPS Tag Method:</b> {gpsInfo ? gpsInfo.sourceLabel : 'N/A'}</div>
            </>
          )}
          {jo && (
            <>
              <div><b>SLA Target:</b> {formatSlaDurationLabel(jo.estimated_hours)}</div>
              <div><b>Deadline / Status:</b> {jo.deadline ? `${fmtTs(jo.deadline)} (${computeJobOrderSlaStatus(jo).badgeLabel})` : 'None'}</div>
            </>
          )}
        </div>

        {(jo?.description || jo?.tat_justification || act?.notes) && (
          <div style={{ border: '1px solid #334155', padding: 12 }}>
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: 11, marginBottom: 4, color: '#334155' }}>
              Work Description &amp; Field Observations
            </div>
            {jo?.description && <div style={{ marginBottom: 6 }}>{jo.description}</div>}
            {jo?.tat_justification && (
              <div style={{ marginBottom: 6 }}>
                <b>TAT / SLA Justification:</b> {jo.tat_justification}
              </div>
            )}
            {act?.notes && <div><i>&ldquo;{act.notes}&rdquo;</i></div>}
          </div>
        )}

        {act && isLeakRepairEligible && (leakLossCalc || leakLossState?.faultAttribution === 'third_party') && (
          <div style={{ border: '1px solid #334155', padding: 12, background: '#f8fafc', display: 'grid', gap: 4 }}>
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: 11, color: '#334155' }}>
              Theoretical Water Wastage &amp; Fault Attribution
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <div>
                <b>Fault Attribution:</b>{' '}
                {leakLossState?.faultAttribution === 'third_party'
                  ? 'Customer / 3rd-Party Fault (Chargeable)'
                  : 'Natural / Wear & Tear (Company NRW)'}
              </div>
              <div>
                <b>Est. Water Loss:</b>{' '}
                {leakLossCalc
                  ? `${leakLossCalc.totalVolumeM3.toFixed(2)} m³ (${leakLossCalc.durationMinutes} min @ ${leakLossCalc.pressurePsi} PSI, Q=${leakLossCalc.flowM3PerSec.toFixed(4)} m³/s)`
                  : 'Not computed'}
              </div>
              {leakLossState?.faultAttribution === 'third_party' && (
                <>
                  <div><b>Responsible Party:</b> {leakLossState.responsibleParty || '—'}</div>
                  <div><b>Account / Plate / Ref:</b> {leakLossState.responsibleAccountNo || '—'}</div>
                </>
              )}
            </div>
          </div>
        )}

        {act && isFlushingEligible && flushingSummary && (flushingSummary.meterStatus !== 'metered' || flushingSummary.totalVolumeM3 !== null) && (
          <div style={{ border: '1px solid #334155', padding: 12, background: '#f8fafc', display: 'grid', gap: 4 }}>
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: 11, color: '#334155' }}>
              Flushing Volume Summary
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <div><b>Mother Meter Status:</b> {formatFlushingMeterStatusLabel(flushingSummary.meterStatus)}</div>
              <div>
                <b>{flushingSummary.meterStatus === 'metered' ? 'Total Flushed Volume:' : 'Est. Theoretical Volume:'}</b>{' '}
                {flushingSummary.totalVolumeM3 !== null ? `${flushingSummary.totalVolumeM3.toFixed(2)} m³` : 'Not computed'}
              </div>
            </div>
          </div>
        )}

        {act && gensetChecklist && gensetHealth && (
          <div style={{ border: '1px solid #334155', padding: 12, background: '#f8fafc', display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: 11, color: '#334155' }}>
                Genset Weekly PMS Inspection Checklist
              </span>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 4,
                  background:
                    gensetHealth.verdict === 'READY'
                      ? '#dcfce7'
                      : gensetHealth.verdict === 'NEEDS_ATTENTION'
                        ? '#fef3c7'
                        : '#fee2e2',
                  color:
                    gensetHealth.verdict === 'READY'
                      ? '#166534'
                      : gensetHealth.verdict === 'NEEDS_ATTENTION'
                        ? '#92400e'
                        : '#991b1b',
                  border: '1px solid #cbd5e1',
                }}
              >
                {gensetHealth.verdictLabel}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              <div><b>Unit Fuel Type:</b> {gensetChecklist.unitFuelType}</div>
              <div><b>Run / Exercise Mode:</b> {formatGensetRunModeLabel(gensetChecklist.runMode)}</div>
              {detStr('gensetCause') && (
                <div><b>Run Cause:</b> {detStr('gensetCause')}</div>
              )}
              <div>
                <b>Run Duration (mins):</b>{' '}
                {gensetChecklist.runMode === 'skipped_ran_outage'
                  ? 'Skipped (Already Ran on Outage)'
                  : gensetChecklist.runDurationMin
                    ? `${gensetChecklist.runDurationMin} mins`
                    : '—'}
              </div>
              <div>
                <b>Hour Meter:</b>{' '}
                {det.runningHours != null && String(det.runningHours).trim() !== '' ? `${String(det.runningHours)} hrs` : '—'}
              </div>
              <div>
                <b>Fuel Level (Init → Final):</b>{' '}
                {det.gensetInitialFuel != null && String(det.gensetInitialFuel).trim() !== '' ? String(det.gensetInitialFuel) : '—'} →{' '}
                {det.gensetFinalFuel != null && String(det.gensetFinalFuel).trim() !== '' ? String(det.gensetFinalFuel) : '—'}
              </div>
              <div><b>Engine Oil Level:</b> {gensetChecklist.oilLevel}</div>
              <div><b>Coolant / Radiator:</b> {gensetChecklist.coolantLevel}</div>
              <div>
                <b>Battery &amp; Cranking:</b> {gensetChecklist.batteryStatus}
                {gensetChecklist.batteryVoltageV ? ` (${gensetChecklist.batteryVoltageV} V)` : ''}
              </div>
              <div><b>Leaks Observed:</b> {gensetChecklist.leaksObserved}</div>
              <div><b>Noise / Vibration:</b> {gensetChecklist.noiseVibration}</div>
              <div><b>Exhaust Smoke:</b> {gensetChecklist.exhaustSmoke}</div>
              <div>
                <b>Output Voltage / Freq:</b>{' '}
                {gensetChecklist.outputVoltageV || gensetChecklist.frequencyHz
                  ? `${gensetChecklist.outputVoltageV || '—'} V / ${gensetChecklist.frequencyHz || '—'} Hz`
                  : '—'}
              </div>
            </div>
            {gensetGuidance && (
              <div style={{ fontSize: 11, color: '#475569' }}>
                <b>Exercise Standard Check:</b> {gensetGuidance.message}
              </div>
            )}
            {gensetHealth.findings.length > 0 && (
              <div style={{ fontSize: 11, color: gensetHealth.verdict === 'CRITICAL' ? '#991b1b' : '#92400e' }}>
                <b>Flagged Findings:</b> {gensetHealth.findings.join(' · ')}
              </div>
            )}
            {gensetChecklist.standbyNote && (
              <div style={{ fontSize: 11 }}>
                <b>Additional Observations / Maintenance Needed:</b> {gensetChecklist.standbyNote}
              </div>
            )}
          </div>
        )}

        {act && telemetryEntries.length > 0 && (
          <div>
            <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: 11, marginBottom: 6, color: '#334155' }}>
              Recorded Field Telemetry &amp; Parameters
            </div>
            <table style={{ ...REPORT_TABLE_STYLE, fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#f1f5f9' }}>
                  <th style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'left', width: '35%' }}>Parameter</th>
                  <th style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'left' }}>Recorded Value</th>
                </tr>
              </thead>
              <tbody>
                {telemetryEntries.map(({ key, label, value }) => (
                  <tr key={key}>
                    <td style={{ border: '1px solid #334155', padding: '5px 8px', fontWeight: 600 }}>
                      {label}
                    </td>
                    <td style={{ border: '1px solid #334155', padding: '5px 8px' }}>{value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <ReportSignatureGrid
          entries={[
            {
              printedName: leadOp?.full_name ?? '',
              roleTitle: 'Prepared By',
              subtitle: 'Assigned Operator / Personnel',
            },
            {
              printedName: verifier?.name ?? '',
              roleTitle: 'Checked / Verified By',
              subtitle: verifier
                ? [verifier.title || 'Supervisor / Operations Head', verifier.reviewedAt ? `Verified ${fmtTs(verifier.reviewedAt)}` : null].filter(Boolean).join(' · ')
                : 'Signature over Printed Name',
            },
          ]}
          lineHeight={38}
          gap={36}
          marginTop={32}
          fontSize={12}
        />
      </div>
    </>
  );
}
