'use client';

import type { DailyActivityRow, JobOrderRow } from '@/lib/activity-types';
import { formatPrintDate } from '@/lib/date';
import type { resolveActivityVerifier } from '@/lib/activity-report-parameters';
import type { formatTaggedGpsPosition } from '@/lib/gps-accuracy';
import {
  PRINT_HAIRLINE,
  PRINT_INK,
  PRINT_META_GRID_STYLE,
  PRINT_NAVY,
  PRINT_SURFACE_TINT,
  PRINT_TABLE_STYLE,
  PRINT_TD_STYLE,
  PRINT_TH_STYLE,
  PrintSectionHeader,
  PrintStatusTag,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
  type PrintStatusTone,
} from '@/components/ReportSheetPrimitives';

type LookupOp = { id: string; full_name: string; position: string | null };
type LookupArea = { id: string; code: string; name: string | null };

interface MeterTestCertificateSheetProps {
  orgName: string;
  refCode: string;
  activity: DailyActivityRow | null;
  jobOrder: JobOrderRow | null;
  areaObj?: LookupArea;
  leadOp?: LookupOp;
  verifier: ReturnType<typeof resolveActivityVerifier>;
  gpsInfo: ReturnType<typeof formatTaggedGpsPosition>;
  fetchedSig: { id: string; data: string | null } | null;
  preparedSignatureUrl?: string | null;
  verifiedSignatureUrl?: string | null;
}

const fmtTs = formatReportPrintedTs;

export default function MeterTestCertificateSheet({
  orgName,
  refCode,
  activity: act,
  jobOrder: jo,
  areaObj,
  leadOp,
  verifier,
  gpsInfo,
  fetchedSig,
  preparedSignatureUrl = null,
  verifiedSignatureUrl = null,
}: MeterTestCertificateSheetProps) {
  const det: Record<string, unknown> = act?.details ?? {};
  const detPrim = (k: string): string | number | null => {
    const v = det[k];
    return typeof v === 'string' || typeof v === 'number' ? v : null;
  };
  const detStr = (k: string, fallback = ''): string => {
    const v = det[k];
    return typeof v === 'string' && v ? v : fallback;
  };

  const rawDate = act?.activity_date ?? (jo?.created_at ? jo.created_at.slice(0, 10) : '');
  const rawVerdict = detStr('verdict');
  const verdictTone: PrintStatusTone =
    rawVerdict.toLowerCase() === 'passed'
      ? 'ok'
      : rawVerdict.toLowerCase() === 'failed'
        ? 'danger'
        : 'neutral';
  const verdictLabel = rawVerdict
    ? `${rawVerdict.replace(/\b\w/g, (c) => c.toUpperCase())}${detStr('recommendation') ? ` · ${detStr('recommendation')}` : ''}`
    : 'Incomplete';

  return (
    <>
      <ReportLetterhead
        variant="calm"
        orgName={orgName}
        eyebrow={orgName || 'BP Waterworks, Inc.'}
        title="Water Meter Volumetric Test Certificate"
        refCode={refCode}
        dateLabel={`Date: ${rawDate ? formatPrintDate(rawDate) : 'N/A'}`}
        printedTs={fmtTs(new Date().toISOString())}
      />

      <div style={{ display: 'grid', gap: 16, fontSize: 12, color: PRINT_INK, marginTop: 14 }}>
        <div style={PRINT_META_GRID_STYLE}>
          <div><b>Customer Account #:</b> <span style={{ fontVariantNumeric: 'tabular-nums' }}>{detPrim('accountNumber') ?? jo?.account_number ?? 'N/A'}</span></div>
          <div><b>Account Name:</b> {detPrim('accountName') ?? jo?.account_name ?? 'N/A'}</div>
          <div><b>Area / Station:</b> {areaObj ? `${areaObj.code}${areaObj.name ? ` (${areaObj.name})` : ''}` : 'N/A'}</div>
          <div><b>Block &amp; Lot / Site:</b> {act?.block_lot ?? jo?.block_lot ?? act?.site_or_well ?? 'N/A'}</div>
          <div><b>Meter Brand:</b> {detPrim('meterBrand') ?? 'N/A'}</div>
          <div><b>Serial #:</b> <span style={{ fontVariantNumeric: 'tabular-nums' }}>{detPrim('meterSerialNumber') ?? 'N/A'}</span></div>
          <div><b>Size:</b> {detPrim('meterSize') ?? '1/2"'} ({detPrim('meterNature') ?? 'Old'})</div>
          <div><b>Test Type:</b> {detPrim('testNature') ?? 'Re-testing'} (Ref: {detPrim('refVolumeM3') ?? 0.01} m³)</div>
          {verifier && (
            <div style={{ gridColumn: gpsInfo ? undefined : '1 / -1' }}>
              <b>Checked / Verified By:</b> {verifier.name}
              {verifier.reviewedAt ? ` (${fmtTs(verifier.reviewedAt)})` : ''}
            </div>
          )}
          {gpsInfo && (
            <div style={{ gridColumn: verifier ? undefined : '1 / -1', fontVariantNumeric: 'tabular-nums' }}>
              <b>GPS Position:</b>{' '}
              <a href={gpsInfo.mapUrl} target="_blank" rel="noreferrer" style={{ color: PRINT_NAVY, textDecoration: 'underline' }}>
                {gpsInfo.coords}
              </a>{' '}
              ({gpsInfo.sourceLabel})
            </div>
          )}
        </div>

        <div>
          <PrintSectionHeader title="Volumetric Calibration Trials" />
          <table style={{ ...PRINT_TABLE_STYLE, fontSize: 11.5 }}>
            <thead>
              <tr>
                <th style={PRINT_TH_STYLE}>Test Stage</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Reading (m³)</th>
                <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>% Error (Allowed: ±5.00%)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={PRINT_TD_STYLE}>Initial Reading</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{detPrim('initialReading') ?? '—'}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>—</td>
              </tr>
              <tr>
                <td style={PRINT_TD_STYLE}>Trial 1 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{detPrim('reading1') ?? '—'}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>{detPrim('err1') !== null ? `${detPrim('err1')}%` : '—'}</td>
              </tr>
              <tr>
                <td style={PRINT_TD_STYLE}>Trial 2 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{detPrim('reading2') ?? '—'}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>{detPrim('err2') !== null ? `${detPrim('err2')}%` : '—'}</td>
              </tr>
              <tr>
                <td style={PRINT_TD_STYLE}>Trial 3 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{detPrim('reading3') ?? '—'}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>{detPrim('err3') !== null ? `${detPrim('err3')}%` : '—'}</td>
              </tr>
              <tr style={{ background: PRINT_SURFACE_TINT, fontWeight: 700 }}>
                <td colSpan={2} style={{ ...PRINT_TD_STYLE, borderBottom: `1.5px solid ${PRINT_NAVY}` }}>
                  Average Volumetric Error &amp; Verdict
                </td>
                <td style={{ ...PRINT_TD_STYLE, borderBottom: `1.5px solid ${PRINT_NAVY}`, textAlign: 'right' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end' }}>
                    {detPrim('avgErr') !== null && <span>{detPrim('avgErr')}%</span>}
                    <PrintStatusTag label={verdictLabel} tone={verdictTone} />
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {act?.notes && (
          <div style={{ border: PRINT_HAIRLINE, borderRadius: 6, padding: 10, fontSize: 11.5 }}>
            <b>Remarks:</b> {act.notes}
          </div>
        )}

        <ReportSignatureGrid
          variant="calm"
          entries={[
            {
              signatureUrl: preparedSignatureUrl,
              signatureAlt: 'Tested by signature',
              printedName: leadOp?.full_name ?? '',
              roleTitle: 'Tested By',
              subtitle: 'Field Technician / Operator',
            },
            {
              signatureUrl:
                act?.signature_data !== undefined
                  ? act.signature_data
                  : fetchedSig && act && fetchedSig.id === act.id
                    ? fetchedSig.data
                    : null,
              signatureAlt: 'Witness signature',
              emptySignatureText: 'No signature captured',
              roleTitle: `Witnessed By: ${detStr('witnessedBy', 'Customer Representative')}`,
              subtitle: 'Signature over Printed Name',
            },
            {
              signatureUrl: verifiedSignatureUrl,
              signatureAlt: 'Verified by signature',
              printedName: verifier?.name ?? '',
              roleTitle: 'Verified / Noted By',
              subtitle: verifier
                ? [verifier.title || 'Supervisor / Operations Head', verifier.reviewedAt ? `Verified ${fmtTs(verifier.reviewedAt)}` : null].filter(Boolean).join(' · ')
                : 'Supervisor / Operations Head',
            },
          ]}
          lineHeight={52}
          gap={18}
          marginTop={24}
          fontSize={11.5}
        />
      </div>
    </>
  );
}
