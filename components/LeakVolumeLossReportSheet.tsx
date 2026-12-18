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
    <div className="paper-volume">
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
      <div className="paper-meta">
        <div><b>Business Area / Station:</b> {areaLabel || '—'}</div>
        <div><b>Location / Site:</b> {locationLine}</div>
        <div><b>Pipe Size &amp; Spec:</b> {pipeSize}</div>
        <div><b>Leak Classification / Cause:</b> {leakType}</div>
        <div className="paper-fault">
          <b>Fault Attribution:</b>
          <PrintStatusTag
            label={isThirdParty ? 'Customer / 3rd-Party Fault (Chargeable)' : 'Natural / Wear & Tear (Company NRW)'}
            tone={isThirdParty ? 'danger' : 'info'}
          />
        </div>
        <div><b>GPS Position:</b> {gpsInfo ? `${gpsInfo.coords} (${gpsInfo.sourceLabel})` : 'Not tagged'}</div>
        {verifiedByName && (
          <div className={isThirdParty ? 'paper-full' : undefined}>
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

        <div className="paper-callout paper-leak-callout">
          <div className="paper-formula">
            <div className="paper-formula-title">Formula Used (Torricelli Orifice Equation):</div>
            <div className="paper-equation">
              <div>Q = μ × A × √(2ΔP / ρ)</div>
              <div>V = Q × t</div>
              <div>{calc?.formulaAreaText ?? (leak.openingShape === 'slit' ? 'A = L × W' : 'A = π(d/2)²')}</div>
            </div>
            <div className="paper-formula-note">
              Theoretical orifice discharge estimate based on field observed data.
            </div>
          </div>

          <div className="paper-result">
            <div className="paper-result-label">
              Total Volume
            </div>
            <div className="paper-result-value">
              {calc ? `${calc.totalVolumeM3.toFixed(2)} m³` : 'Not computed'}
            </div>
            <div className="paper-result-unit">
              cubic meters
            </div>
          </div>
        </div>

        {/* Field Observed Data */}
        <table className="paper-table">
          <thead>
            <tr>
              <th className="paper-parameter-column">
                Symbol &amp; Parameter Description
              </th>
              <th className="paper-number paper-value-column">
                Field Observed Data
              </th>
              <th className="paper-unit-column">Unit</th>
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
                <td>{label}</td>
                <td className="paper-number paper-strong">
                  {value}
                </td>
                <td>{unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Section II: Items Summary (Quantity & Unit Only; Cost left blank for Billing area tariff) */}
      <div>
        <PrintSectionHeader title="II. Chargeable Items & Materials Used" />
        <table className="paper-table">
          <thead>
            <tr>
              <th className="paper-item-column">Items</th>
              <th className="paper-number paper-quantity-column">Quantity</th>
              <th className="paper-center paper-billing-unit-column">Unit</th>
              <th className="paper-number paper-cost-column">Cost (For Billing)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="paper-strong">Water Loss</td>
              <td className="paper-number paper-strong">
                {calc ? calc.totalVolumeM3.toFixed(2) : '—'}
              </td>
              <td className="paper-center">m³</td>
              <td className="paper-number paper-muted"></td>
            </tr>
            <tr>
              <td className="paper-strong">Labor</td>
              <td className="paper-number">1</td>
              <td className="paper-center">lot</td>
              <td className="paper-number paper-muted"></td>
            </tr>
            <tr className="paper-band">
              <td colSpan={4} className="paper-strong paper-heading">Materials Used</td>
            </tr>
            {materials.length === 0 ? (
              <tr>
                <td colSpan={4} className="paper-muted paper-empty">
                  No materials recorded
                </td>
              </tr>
            ) : (
              materials.map((m, idx) => (
                <tr key={idx}>
                  <td className="paper-material">{m.item}</td>
                  <td className="paper-number">{m.qty}</td>
                  <td className="paper-center">{m.unit}</td>
                  <td></td>
                </tr>
              ))
            )}
            <tr className="paper-total">
              <td colSpan={3} className="paper-number paper-heading">
                TOTAL CHARGEABLE AMOUNT (Php — per Area Rate):
              </td>
              <td></td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="paper-footnote">
        Note: Water tariff rate per m³, labor valuation, and material unit prices vary per area and are priced manually by Billing / Accounting.
      </div>

      {/* Signatures */}
      <ReportSignatureGrid variant="calm" entries={sigEntries} gap={24} />
    </div>
  );
}
