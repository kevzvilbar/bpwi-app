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
  PRINT_CALLOUT_STYLE,
  PRINT_HAIRLINE,
  PRINT_INK,
  PRINT_META_GRID_STYLE,
  PRINT_MUTED,
  PRINT_NAVY,
  PRINT_RULE_NAVY,
  PRINT_SURFACE_TINT,
  PRINT_TABLE_STYLE,
  PRINT_TD_STYLE,
  PRINT_TH_STYLE,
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
    <div style={{ color: PRINT_INK, fontSize: 11.5, lineHeight: 1.35, display: 'grid', gap: 14, fontVariantNumeric: 'tabular-nums' }}>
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
      <div style={PRINT_META_GRID_STYLE}>
        <div><b>Business Area / Station:</b> {areaLabel || '—'}</div>
        <div><b>Location / Line:</b> {locationLine}</div>
        <div><b>Mother Meter Status:</b> {formatFlushingMeterStatusLabel(summary.meterStatus)}</div>
        <div><b>Volume Basis:</b> {basisLabel}</div>
        <div style={{ gridColumn: verifiedByName ? undefined : '1 / -1' }}>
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
        <div
          style={{
            ...PRINT_CALLOUT_STYLE,
            display: 'grid',
            gridTemplateColumns: '1.25fr 0.75fr',
            gap: 12,
            alignItems: 'center',
          }}
        >
          {isOrifice ? (
            <div style={{ fontSize: 11 }}>
              <div style={{ fontWeight: 700, color: PRINT_NAVY, marginBottom: 4 }}>Formula Used (Torricelli Orifice Equation):</div>
              <div style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11.5, paddingLeft: 10, display: 'grid', gap: 2 }}>
                <div>Q = μ × A × √(2ΔP / ρ), &nbsp; ρ = {WATER_DENSITY_KG_M3.toLocaleString()} kg/m³</div>
                <div>V = Σ (Q × t), &nbsp; A = π(d/2)²</div>
              </div>
              <div style={{ fontSize: 9.8, color: PRINT_MUTED, marginTop: 4 }}>
                Theoretical orifice discharge estimate computed across {summary.blowOffPoints.length} blow-off point(s).
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 11 }}>
              <div style={{ fontWeight: 700, color: PRINT_NAVY, marginBottom: 4 }}>Formula Used (Meter Differential):</div>
              <div style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11.5, paddingLeft: 10, display: 'grid', gap: 2 }}>
                <div>V = Final Reading − Initial Reading</div>
                <div>
                  Mother Meter: {summary.motherMeterInitial ?? '—'} → {summary.motherMeterFinal ?? '—'} m³
                  {summary.motherMeterVolumeM3 !== null ? ` (${summary.motherMeterVolumeM3.toFixed(2)} m³)` : ''}
                </div>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gap: 4 }}>
            <div style={{ fontWeight: 700, fontSize: 10.5, color: PRINT_MUTED, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Total Flushing Volume
            </div>
            <div
              style={{
                border: PRINT_RULE_NAVY,
                borderRadius: 6,
                background: '#ffffff',
                color: PRINT_NAVY,
                padding: '6px 10px',
                textAlign: 'center',
                fontWeight: 700,
                fontSize: 16,
              }}
            >
              {summary.totalVolumeM3 !== null ? `${summary.totalVolumeM3.toFixed(2)} m³` : 'Not computed'}
            </div>
            <div style={{ textAlign: 'center', fontSize: 10, color: PRINT_MUTED }}>cubic meters</div>
          </div>
        </div>
      </div>

      {/* Section II: Per Blow-Off Point Breakdown */}
      <div>
        <PrintSectionHeader title="II. Blow-Off Points & Field Observed Data" />
        {isOrifice ? (
          <table style={{ ...PRINT_TABLE_STYLE, fontSize: 10.5 }}>
            <thead>
              <tr>
                <th style={PRINT_TH_STYLE}>Blow-Off Point</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>d (mm)</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>h (PSI / ΔP Pa)</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>μ</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>A (m²)</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Q (m³/s)</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Duration</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Volume (m³)</th>
              </tr>
            </thead>
            <tbody>
              {summary.blowOffPoints.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ ...PRINT_TD_STYLE, textAlign: 'center', color: PRINT_MUTED }}>
                    No blow-off points recorded.
                  </td>
                </tr>
              ) : (
                summary.blowOffPoints.map((pt, i) => {
                  const o = pt.orifice;
                  const tw = pt.startTime && pt.endTime ? ` (${pt.startTime}–${pt.endTime})` : '';
                  return (
                    <tr key={i}>
                      <td style={{ ...PRINT_TD_STYLE, fontWeight: 600 }}>{pt.name}</td>
                      <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                        {o?.diameterMm ?? '—'}
                      </td>
                      <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                        {o ? `${o.pressurePsi} / ${o.deltaPa.toFixed(0)}` : '—'}
                      </td>
                      <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                        {o ? o.dischargeCoeff.toFixed(2) : '—'}
                      </td>
                      <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                        {o ? o.areaM2.toFixed(4) : '—'}
                      </td>
                      <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                        {o ? o.flowM3PerSec.toFixed(4) : '—'}
                      </td>
                      <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                        {o ? `${o.durationMinutes}m${tw}` : '—'}
                      </td>
                      <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                        {pt.volumeM3 !== null ? pt.volumeM3.toFixed(2) : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
              <tr style={{ background: PRINT_SURFACE_TINT, fontWeight: 700 }}>
                <td colSpan={7} style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>
                  TOTAL FLUSHING VOLUME:
                </td>
                <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>
                  {summary.totalVolumeM3 !== null ? `${summary.totalVolumeM3.toFixed(2)} m³` : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        ) : (
          <table style={PRINT_TABLE_STYLE}>
            <thead>
              <tr>
                <th style={PRINT_TH_STYLE}>Blow-Off Point</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Initial (m³)</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Final (m³)</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Volume (m³)</th>
              </tr>
            </thead>
            <tbody>
              {summary.blowOffPoints.map((pt, i) => (
                <tr key={i}>
                  <td style={{ ...PRINT_TD_STYLE, fontWeight: 600 }}>{pt.name}</td>
                  <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{pt.initialRead ?? '—'}</td>
                  <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{pt.finalRead ?? '—'}</td>
                  <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                    {pt.volumeM3 !== null ? pt.volumeM3.toFixed(2) : '—'}
                  </td>
                </tr>
              ))}
              <tr style={{ background: PRINT_SURFACE_TINT, fontWeight: 700 }}>
                <td colSpan={3} style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>
                  TOTAL FLUSHING VOLUME ({summary.basis === 'mother_meter' ? 'Mother Meter' : 'Blow-Off Sum'}):
                </td>
                <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>
                  {summary.totalVolumeM3 !== null ? `${summary.totalVolumeM3.toFixed(2)} m³` : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      {activity.notes && (
        <div style={{ border: PRINT_HAIRLINE, borderRadius: 6, padding: '8px 10px', fontSize: 11 }}>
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
