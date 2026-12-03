'use client';

import type { DailyActivityRow, JobOrderRow } from '@/lib/activity-types';
import type { resolveActivityVerifier } from '@/lib/activity-report-parameters';
import type { formatTaggedGpsPosition } from '@/lib/gps-accuracy';
import {
  REPORT_TABLE_STYLE,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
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

  return (
    <>
      <ReportLetterhead
        orgName={orgName}
        eyebrow={orgName || 'BP Waterworks, Inc.'}
        title="Water Meter Volumetric Test Certificate"
        refCode={refCode}
        dateLabel={`Date: ${act?.activity_date ?? (jo?.created_at ? jo.created_at.slice(0, 10) : 'N/A')}`}
        printedTs={fmtTs(new Date().toISOString())}
      />

      <div style={{ display: 'grid', gap: 16, fontSize: 12.5 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, border: '1px solid #334155', padding: 12 }}>
          <div><b>Customer Account #:</b> {detPrim('accountNumber') ?? jo?.account_number ?? 'N/A'}</div>
          <div><b>Account Name:</b> {detPrim('accountName') ?? jo?.account_name ?? 'N/A'}</div>
          <div><b>Area / Station:</b> {areaObj ? `${areaObj.code}${areaObj.name ? ` (${areaObj.name})` : ''}` : 'N/A'}</div>
          <div><b>Block &amp; Lot / Site:</b> {act?.block_lot ?? jo?.block_lot ?? act?.site_or_well ?? 'N/A'}</div>
          <div><b>Meter Brand:</b> {detPrim('meterBrand') ?? 'N/A'}</div>
          <div><b>Serial #:</b> {detPrim('meterSerialNumber') ?? 'N/A'}</div>
          <div><b>Size:</b> {detPrim('meterSize') ?? '1/2"'} ({detPrim('meterNature') ?? 'Old'})</div>
          <div><b>Test Type:</b> {detPrim('testNature') ?? 'Re-testing'} (Ref: {detPrim('refVolumeM3') ?? 0.01} m³)</div>
          {verifier && (
            <div style={{ gridColumn: gpsInfo ? undefined : '1 / -1' }}>
              <b>Checked / Verified By:</b> {verifier.name}
              {verifier.reviewedAt ? ` (${fmtTs(verifier.reviewedAt)})` : ''}
            </div>
          )}
          {gpsInfo && (
            <div style={{ gridColumn: verifier ? undefined : '1 / -1' }}>
              <b>GPS Position:</b>{' '}
              <a href={gpsInfo.mapUrl} target="_blank" rel="noreferrer" style={{ color: '#0f172a', textDecoration: 'underline' }}>
                {gpsInfo.coords}
              </a>{' '}
              ({gpsInfo.sourceLabel})
            </div>
          )}
        </div>

        <table style={{ ...REPORT_TABLE_STYLE, fontSize: 12 }}>
          <thead>
            <tr style={{ background: '#f1f5f9' }}>
              <th style={{ border: '1px solid #334155', padding: '7px 8px', textAlign: 'left' }}>Test Stage</th>
              <th style={{ border: '1px solid #334155', padding: '7px 8px', textAlign: 'right' }}>Reading (m³)</th>
              <th style={{ border: '1px solid #334155', padding: '7px 8px', textAlign: 'right' }}>% Error (Allowed: ±5.00%)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ border: '1px solid #334155', padding: '6px 8px' }}>Initial Reading</td>
              <td style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right' }}>{detPrim('initialReading') ?? '—'}</td>
              <td style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right' }}>—</td>
            </tr>
            <tr>
              <td style={{ border: '1px solid #334155', padding: '6px 8px' }}>Trial 1 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
              <td style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right' }}>{detPrim('reading1') ?? '—'}</td>
              <td style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>{detPrim('err1') !== null ? `${detPrim('err1')}%` : '—'}</td>
            </tr>
            <tr>
              <td style={{ border: '1px solid #334155', padding: '6px 8px' }}>Trial 2 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
              <td style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right' }}>{detPrim('reading2') ?? '—'}</td>
              <td style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>{detPrim('err2') !== null ? `${detPrim('err2')}%` : '—'}</td>
            </tr>
            <tr>
              <td style={{ border: '1px solid #334155', padding: '6px 8px' }}>Trial 3 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
              <td style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right' }}>{detPrim('reading3') ?? '—'}</td>
              <td style={{ border: '1px solid #334155', padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>{detPrim('err3') !== null ? `${detPrim('err3')}%` : '—'}</td>
            </tr>
            <tr style={{ background: '#f8fafc', fontWeight: 800 }}>
              <td colSpan={2} style={{ border: '1px solid #334155', padding: '8px' }}>Average Volumetric Error &amp; Verdict</td>
              <td style={{ border: '1px solid #334155', padding: '8px', textAlign: 'right' }}>
                {detPrim('avgErr') !== null ? `${detPrim('avgErr')}% — ${detStr('verdict').toUpperCase()} (${detStr('recommendation').toUpperCase()})` : 'Incomplete'}
              </td>
            </tr>
          </tbody>
        </table>

        {act?.notes && (
          <div style={{ border: '1px solid #cbd5e1', padding: 10, fontSize: 12 }}>
            <b>Remarks:</b> {act.notes}
          </div>
        )}

        <ReportSignatureGrid
          entries={[
            {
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
              printedName: verifier?.name ?? '',
              roleTitle: 'Verified / Noted By',
              subtitle: verifier
                ? [verifier.title || 'Supervisor / Operations Head', verifier.reviewedAt ? `Verified ${fmtTs(verifier.reviewedAt)}` : null].filter(Boolean).join(' · ')
                : 'Supervisor / Operations Head',
            },
          ]}
          lineHeight={52}
          gap={18}
          marginTop={28}
          fontSize={12}
        />
      </div>
    </>
  );
}
