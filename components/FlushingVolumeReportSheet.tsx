'use client';

import type { DailyActivityRow } from '@/lib/activity-types';
import { formatPrintDate } from '@/lib/date';
import { formatTaggedGpsPosition } from '@/lib/gps-accuracy';
import {
  WATER_DENSITY_KG_M3,
  formatFlushingMeterStatusLabel,
  hydrateFlushingSummaryFromDetails,
} from '@/lib/flushing-volume';
import {
  BPWI_COMPANY_ADDRESS,
  PrintSectionHeader,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
} from '@/components/ReportSheetPrimitives';

interface FlushingVolumeReportSheetProps {
  activity: DailyActivityRow;
  orgName: string;
  areaLabel: string;
  leadOpName: string;
  crewNames?: string[];
  verifiedByName?: string | null;
  verifiedByTitle?: string | null;
  verifiedAt?: string | null;
  preparedSignatureUrl?: string | null;
  verifiedSignatureUrl?: string | null;
}

/**
 * Printable BPWI "COMPUTATION OF FLUSHING VOLUME" sheet matching BPWI's orifice volume format
 * (without billing/cost rows). Supports Metered differentials and per-blow-off Torricelli math.
 */
export default function FlushingVolumeReportSheet({
  activity,
  orgName,
  areaLabel,
  leadOpName,
  crewNames = [],
  verifiedByName = null,
  verifiedByTitle = null,
  verifiedAt = null,
  preparedSignatureUrl = null,
  verifiedSignatureUrl = null,
}: FlushingVolumeReportSheetProps) {
  const d = activity.details ?? {};
  const summary = hydrateFlushingSummaryFromDetails(d);
  const gpsInfo = formatTaggedGpsPosition(activity.gps_lat, activity.gps_lng, d);
  const refCode = `ACT-${activity.id.slice(0, 8).toUpperCase()}`;
  const locationLine = [activity.site_or_well, activity.block_lot].filter(Boolean).join(' · ') || '—';
  const isOrifice = summary.meterStatus !== 'metered';

  const basisLabel =
    summary.basis === 'orifice_theoretical'
      ? 'Theoretical Orifice Computation (Blow-Off Sum)'
      : summary.basis === 'mother_meter'
        ? 'Mother Meter Reading (Final − Initial)'
        : summary.basis === 'blowoff_meters'
          ? 'Blow-Off Meters Sum (Final − Initial)'
          : 'Not computed';

  return (
    <div className="paper-volume">
      <ReportLetterhead
        variant="calm"
        orgName={orgName}
        subtitle={BPWI_COMPANY_ADDRESS}
        title="Computation of Flushing Volume"
        refCode={refCode}
        dateLabel={`Date: ${formatPrintDate(activity.activity_date)}`}
        printedTs={formatReportPrintedTs(new Date().toISOString())}
      />

      {/* Site & Meter Metadata */}
      <div className="paper-meta">
        <div><b>Business Area / Station:</b> {areaLabel || '—'}</div>
        <div><b>Location / Line:</b> {locationLine}</div>
        <div><b>Mother Meter Status:</b> {formatFlushingMeterStatusLabel(summary.meterStatus)}</div>
        <div><b>Volume Basis:</b> {basisLabel}</div>
        <div className={verifiedByName ? undefined : 'paper-full'}>
          <b>GPS Position:</b> {gpsInfo ? `${gpsInfo.coords} (${gpsInfo.sourceLabel})` : 'Not tagged'}
        </div>
        {verifiedByName && (
          <div>
            <b>Checked / Verified By:</b> {verifiedByName}
            {verifiedAt ? ` (${formatReportPrintedTs(verifiedAt)})` : ''}
          </div>
        )}
      </div>

      {/* Section I: Formula & Total Volume Callout */}
      <div>
        <PrintSectionHeader title="I. Computation Summary" />
        <div className="paper-callout paper-flushing-callout">
          {isOrifice ? (
            <div className="paper-formula">
              <div className="paper-formula-title">Formula Used (Torricelli Orifice Equation):</div>
              <div className="paper-equation">
                <div>Q = μ × A × √(2ΔP / ρ), &nbsp; ρ = {WATER_DENSITY_KG_M3.toLocaleString()} kg/m³</div>
                <div>V = Σ (Q × t), &nbsp; A = π(d/2)²</div>
              </div>
              <div className="paper-formula-note">
                Theoretical orifice discharge estimate computed across {summary.blowOffPoints.length} blow-off point(s).
              </div>
            </div>
          ) : (
            <div className="paper-formula">
              <div className="paper-formula-title">Formula Used (Meter Differential):</div>
              <div className="paper-equation">
                <div>V = Final Reading − Initial Reading</div>
                <div>
                  Mother Meter: {summary.motherMeterInitial ?? '—'} → {summary.motherMeterFinal ?? '—'} m³
                  {summary.motherMeterVolumeM3 !== null ? ` (${summary.motherMeterVolumeM3.toFixed(2)} m³)` : ''}
                </div>
              </div>
            </div>
          )}

          <div className="paper-result">
            <div className="paper-result-label">
              Total Flushing Volume
            </div>
            <div className="paper-result-value">
              {summary.totalVolumeM3 !== null ? `${summary.totalVolumeM3.toFixed(2)} m³` : 'Not computed'}
            </div>
            <div className="paper-result-unit">cubic meters</div>
          </div>
        </div>
      </div>

      {/* Section II: Per Blow-Off Point Breakdown */}
      <div>
        <PrintSectionHeader title="II. Blow-Off Points & Field Observed Data" />
        {isOrifice ? (
          <table className="paper-table paper-table-dense">
            <thead>
              <tr>
                <th>Blow-Off Point</th>
                <th className="paper-number">d (mm)</th>
                <th className="paper-number">h (PSI / ΔP Pa)</th>
                <th className="paper-number">μ</th>
                <th className="paper-number">A (m²)</th>
                <th className="paper-number">Q (m³/s)</th>
                <th className="paper-number">Duration</th>
                <th className="paper-number">Volume (m³)</th>
              </tr>
            </thead>
            <tbody>
              {summary.blowOffPoints.length === 0 ? (
                <tr>
                  <td colSpan={8} className="paper-center paper-muted">
                    No blow-off points recorded.
                  </td>
                </tr>
              ) : (
                summary.blowOffPoints.map((pt, i) => {
                  const o = pt.orifice;
                  const tw = pt.startTime && pt.endTime ? ` (${pt.startTime}–${pt.endTime})` : '';
                  return (
                    <tr key={i}>
                      <td className="paper-label">{pt.name}</td>
                      <td className="paper-number">
                        {o?.diameterMm ?? '—'}
                      </td>
                      <td className="paper-number">
                        {o ? `${o.pressurePsi} / ${o.deltaPa.toFixed(0)}` : '—'}
                      </td>
                      <td className="paper-number">
                        {o ? o.dischargeCoeff.toFixed(2) : '—'}
                      </td>
                      <td className="paper-number">
                        {o ? o.areaM2.toFixed(4) : '—'}
                      </td>
                      <td className="paper-number">
                        {o ? o.flowM3PerSec.toFixed(4) : '—'}
                      </td>
                      <td className="paper-number">
                        {o ? `${o.durationMinutes}m${tw}` : '—'}
                      </td>
                      <td className="paper-number paper-strong">
                        {pt.volumeM3 !== null ? pt.volumeM3.toFixed(2) : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
              <tr className="paper-total">
                <td colSpan={7} className="paper-number paper-heading">
                  TOTAL FLUSHING VOLUME:
                </td>
                <td className="paper-number paper-heading">
                  {summary.totalVolumeM3 !== null ? `${summary.totalVolumeM3.toFixed(2)} m³` : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        ) : (
          <table className="paper-table">
            <thead>
              <tr>
                <th>Blow-Off Point</th>
                <th className="paper-number">Initial (m³)</th>
                <th className="paper-number">Final (m³)</th>
                <th className="paper-number">Volume (m³)</th>
              </tr>
            </thead>
            <tbody>
              {summary.blowOffPoints.map((pt, i) => (
                <tr key={i}>
                  <td className="paper-label">{pt.name}</td>
                  <td className="paper-number">{pt.initialRead ?? '—'}</td>
                  <td className="paper-number">{pt.finalRead ?? '—'}</td>
                  <td className="paper-number paper-strong">
                    {pt.volumeM3 !== null ? pt.volumeM3.toFixed(2) : '—'}
                  </td>
                </tr>
              ))}
              <tr className="paper-total">
                <td colSpan={3} className="paper-number paper-heading">
                  TOTAL FLUSHING VOLUME ({summary.basis === 'mother_meter' ? 'Mother Meter' : 'Blow-Off Sum'}):
                </td>
                <td className="paper-number paper-heading">
                  {summary.totalVolumeM3 !== null ? `${summary.totalVolumeM3.toFixed(2)} m³` : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      {activity.notes && (
        <div className="paper-volume-note">
          <b>Field Observations / Notes:</b> <i>&ldquo;{activity.notes}&rdquo;</i>
        </div>
      )}

      {/* Signatures */}
      <ReportSignatureGrid
        variant="calm"
        entries={[
          {
            signatureUrl: preparedSignatureUrl,
            signatureAlt: 'Prepared by signature',
            printedName: leadOpName,
            roleTitle: 'Prepared By (Field Operations)',
            subtitle: crewNames.length > 0 ? `Crew: ${crewNames.join(', ')}` : 'Lead Operator / Personnel',
          },
          {
            signatureUrl: verifiedSignatureUrl,
            signatureAlt: 'Verified by signature',
            printedName: verifiedByName ?? '',
            roleTitle: 'Checked / Verified By',
            subtitle: verifiedByName
              ? [verifiedByTitle || 'Supervisor / Operations Head', verifiedAt ? `Verified ${formatReportPrintedTs(verifiedAt)}` : null].filter(Boolean).join(' · ')
              : 'Supervisor / Operations Head',
          },
        ]}
        gap={36}
      />
    </div>
  );
}
