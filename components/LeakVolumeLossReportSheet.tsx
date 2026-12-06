'use client';

import type { DailyActivityRow } from '@/lib/activity-types';
import { formatPrintDate } from '@/lib/date';
import { formatTaggedGpsPosition } from '@/lib/gps-accuracy';
import {
  WATER_DENSITY_KG_M3,
  computeLeakVolumeLoss,
  hydrateLeakLossDetails,
} from '@/lib/leak-volume-loss';
import {
  BPWI_COMPANY_ADDRESS,
  PRINT_CALLOUT_STYLE,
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
  PrintStatusTag,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
} from '@/components/ReportSheetPrimitives';

interface LeakVolumeLossReportSheetProps {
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
 * Printable BPWI "COMPUTATION OF VOLUME LOSS" document modeled on the official Excel sheet:
 * computes theoretical orifice water wastage (m³) and lists Labor (1 lot) + Materials Used
 * with intentionally blank Cost cells for manual area-tariff pricing by Billing.
 */
export default function LeakVolumeLossReportSheet({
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
}: LeakVolumeLossReportSheetProps) {
  const d = activity.details ?? {};
  const leak = hydrateLeakLossDetails(d);
  const calc = computeLeakVolumeLoss(leak);
  const gpsInfo = formatTaggedGpsPosition(activity.gps_lat, activity.gps_lng, d);
  const refCode = `ACT-${activity.id.slice(0, 8).toUpperCase()}`;

  const pipeSize = typeof d.pipeSize === 'string' && d.pipeSize.trim() ? d.pipeSize.trim() : '—';
  const leakType = typeof d.leakType === 'string' && d.leakType.trim() ? d.leakType.trim() : '—';
  const isThirdParty = leak.faultAttribution === 'third_party';

  const materials = Array.isArray(d.usedMaterials)
    ? d.usedMaterials
        .filter((m): m is { item?: unknown; qty?: unknown; unit?: unknown } => typeof m === 'object' && m !== null)
        .map((m) => ({
          item: String(m.item ?? '').trim(),
          qty: String(m.qty ?? '').trim() || '1',
          unit: typeof m.unit === 'string' && m.unit.trim() ? m.unit.trim() : 'pcs',
        }))
        .filter((m) => m.item !== '')
    : [];

  const locationLine = [activity.site_or_well, activity.block_lot].filter(Boolean).join(' · ') || '—';
  const timeWindow =
    leak.leakReportedAt && leak.valveIsolatedAt
      ? ` (${leak.leakReportedAt} → ${leak.valveIsolatedAt})`
      : '';

  const sigEntries = [
    {
      signatureUrl: preparedSignatureUrl,
      signatureAlt: 'Prepared by signature',
      printedName: leadOpName,
      roleTitle: 'Prepared By (Field Operations)',
      subtitle: crewNames.length > 0 ? `Crew: ${crewNames.join(', ')}` : 'Lead Operator / Technician',
    },
    {
      signatureUrl: verifiedSignatureUrl,
      signatureAlt: 'Verified by signature',
      printedName: verifiedByName ?? '',
      roleTitle: 'Checked / Verified By',
      subtitle: verifiedByName
        ? [verifiedByTitle || 'Supervisor / Billing Representative', verifiedAt ? `Verified ${formatReportPrintedTs(verifiedAt)}` : null].filter(Boolean).join(' · ')
        : 'Supervisor / Billing Representative',
    },
    ...(isThirdParty
      ? [
          {
            printedName: leak.responsibleParty || '',
            roleTitle: 'Acknowledged By (Responsible Party)',
            subtitle: 'Signature over Printed Name',
          },
        ]
      : []),
  ];

  return (
    <div style={{ color: PRINT_INK, fontSize: 11.5, lineHeight: 1.35, display: 'grid', gap: 14, fontVariantNumeric: 'tabular-nums' }}>
      <ReportLetterhead
        variant="calm"
        orgName={orgName}
        subtitle={BPWI_COMPANY_ADDRESS}
        title="Computation of Volume Loss"
        refCode={refCode}
        dateLabel={`Date: ${formatPrintDate(activity.activity_date)}`}
        printedTs={formatReportPrintedTs(new Date().toISOString())}
      />

      {/* Incident / Site Metadata */}
      <div style={PRINT_META_GRID_STYLE}>
        <div><b>Business Area / Station:</b> {areaLabel || '—'}</div>
        <div><b>Location / Site:</b> {locationLine}</div>
        <div><b>Pipe Size &amp; Spec:</b> {pipeSize}</div>
        <div><b>Leak Classification / Cause:</b> {leakType}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <b>Fault Attribution:</b>
          <PrintStatusTag
            label={isThirdParty ? 'Customer / 3rd-Party Fault (Chargeable)' : 'Natural / Wear & Tear (Company NRW)'}
            tone={isThirdParty ? 'danger' : 'info'}
          />
        </div>
        <div><b>GPS Position:</b> {gpsInfo ? `${gpsInfo.coords} (${gpsInfo.sourceLabel})` : 'Not tagged'}</div>
        {verifiedByName && (
          <div style={{ gridColumn: isThirdParty ? '1 / -1' : undefined }}>
            <b>Checked / Verified By:</b> {verifiedByName}
            {verifiedAt ? ` (${formatReportPrintedTs(verifiedAt)})` : ''}
          </div>
        )}
        {isThirdParty && (
          <>
            <div><b>Responsible Party / Customer:</b> {leak.responsibleParty || '—'}</div>
            <div><b>Account # / Plate # / Ref:</b> {leak.responsibleAccountNo || '—'}</div>
          </>
        )}
      </div>

      {/* Section I: Theoretical Orifice Volume Loss */}
      <div>
        <PrintSectionHeader title="I. Computation of Volume Loss" />

        <div
          style={{
            ...PRINT_CALLOUT_STYLE,
            display: 'grid',
            gridTemplateColumns: '1.2fr 0.8fr',
            gap: 12,
            marginBottom: 10,
            alignItems: 'center',
          }}
        >
          <div style={{ fontSize: 11 }}>
            <div style={{ fontWeight: 700, color: PRINT_NAVY, marginBottom: 4 }}>Formula Used (Torricelli Orifice Equation):</div>
            <div style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11.5, paddingLeft: 10, display: 'grid', gap: 2 }}>
              <div>Q = μ × A × √(2ΔP / ρ)</div>
              <div>V = Q × t</div>
              <div>{calc?.formulaAreaText ?? (leak.openingShape === 'slit' ? 'A = L × W' : 'A = π(d/2)²')}</div>
            </div>
            <div style={{ fontSize: 9.8, color: PRINT_MUTED, marginTop: 4 }}>
              Theoretical orifice discharge estimate based on field observed data.
            </div>
          </div>

          <div style={{ display: 'grid', gap: 4 }}>
            <div style={{ fontWeight: 700, fontSize: 10.5, color: PRINT_MUTED, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Total Volume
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
              {calc ? `${calc.totalVolumeM3.toFixed(2)} m³` : 'Not computed'}
            </div>
            <div style={{ textAlign: 'center', fontSize: 10, color: PRINT_MUTED }}>
              cubic meters
            </div>
          </div>
        </div>

        {/* Field Observed Data */}
        <table style={PRINT_TABLE_STYLE}>
          <thead>
            <tr>
              <th style={{ ...PRINT_TH_STYLE, width: '58%' }}>
                Symbol &amp; Parameter Description
              </th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right', width: '24%' }}>
                Field Observed Data
              </th>
              <th style={{ ...PRINT_TH_STYLE, width: '18%' }}>Unit</th>
            </tr>
          </thead>
          <tbody>
            {[
              ['Q = rate of discharge', calc ? calc.flowM3PerSec.toFixed(4) : '—', 'm³/sec'],
              ['μ = discharge coefficient (dimensionless)', calc ? calc.dischargeCoeff.toFixed(2) : leak.dischargeCoeff || '0.60', '—'],
              ['A = area of leak opening', calc ? calc.areaM2.toFixed(4) : '—', 'm²'],
              ['t = total water-flow duration', calc ? `${calc.durationMinutes} min (${calc.durationHours.toFixed(2)} hr)${timeWindow}` : '—', 'min / hrs'],
              ['ΔP = pressure difference across opening', calc ? calc.deltaPa.toFixed(2) : '—', 'Pa'],
              ['h = average operating / residual pressure', calc ? String(calc.pressurePsi) : leak.pressurePsi || '—', 'psi'],
              ['ρ = density of water (at ambient temp.)', String(WATER_DENSITY_KG_M3), 'kg/m³'],
              leak.openingShape === 'slit'
                ? [
                    'L × W = slit / crack dimensions',
                    calc ? `${calc.slitLengthMm} × ${calc.slitWidthMm}` : `${leak.slitLengthMm || '—'} × ${leak.slitWidthMm || '—'}`,
                    'mm',
                  ]
                : [
                    'd = diameter of damage opening',
                    calc?.diameterMm != null ? String(calc.diameterMm) : leak.diameterMm || '—',
                    'mm',
                  ],
            ].map(([label, value, unit], i) => (
              <tr key={i}>
                <td style={PRINT_TD_STYLE}>{label}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                  {value}
                </td>
                <td style={PRINT_TD_STYLE}>{unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Section II: Items Summary (Quantity & Unit Only; Cost left blank for Billing area tariff) */}
      <div>
        <PrintSectionHeader title="II. Chargeable Items & Materials Used" />
        <table style={PRINT_TABLE_STYLE}>
          <thead>
            <tr>
              <th style={{ ...PRINT_TH_STYLE, width: '48%' }}>Items</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right', width: '16%' }}>Quantity</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'center', width: '14%' }}>Unit</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right', width: '22%' }}>Cost (For Billing)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...PRINT_TD_STYLE, fontWeight: 700 }}>Water Loss</td>
              <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                {calc ? calc.totalVolumeM3.toFixed(2) : '—'}
              </td>
              <td style={{ ...PRINT_TD_STYLE, textAlign: 'center' }}>m³</td>
              <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', color: PRINT_MUTED }}></td>
            </tr>
            <tr>
              <td style={{ ...PRINT_TD_STYLE, fontWeight: 700 }}>Labor</td>
              <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>1</td>
              <td style={{ ...PRINT_TD_STYLE, textAlign: 'center' }}>lot</td>
              <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', color: PRINT_MUTED }}></td>
            </tr>
            <tr style={{ background: PRINT_SURFACE_TINT }}>
              <td colSpan={4} style={{ ...PRINT_TD_STYLE, fontWeight: 700, color: PRINT_NAVY }}>Materials Used</td>
            </tr>
            {materials.length === 0 ? (
              <tr>
                <td colSpan={4} style={{ ...PRINT_TD_STYLE, paddingLeft: 12, color: PRINT_MUTED, fontStyle: 'italic' }}>
                  No materials recorded
                </td>
              </tr>
            ) : (
              materials.map((m, idx) => (
                <tr key={idx}>
                  <td style={{ ...PRINT_TD_STYLE, paddingLeft: 16 }}>{m.item}</td>
                  <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{m.qty}</td>
                  <td style={{ ...PRINT_TD_STYLE, textAlign: 'center' }}>{m.unit}</td>
                  <td style={PRINT_TD_STYLE}></td>
                </tr>
              ))
            )}
            <tr style={{ background: PRINT_SURFACE_TINT, fontWeight: 700 }}>
              <td colSpan={3} style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>
                TOTAL CHARGEABLE AMOUNT (Php — per Area Rate):
              </td>
              <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY }}></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style={{ fontSize: 10, color: PRINT_MUTED }}>
        Note: Water tariff rate per m³, labor valuation, and material unit prices vary per area and are priced manually by Billing / Accounting.
      </div>

      {/* Signatures */}
      <ReportSignatureGrid variant="calm" entries={sigEntries} gap={24} />
    </div>
  );
}
