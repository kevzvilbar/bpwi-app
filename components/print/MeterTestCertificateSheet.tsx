'use client';

import type { DailyActivityRow, JobOrderRow } from '@/lib/activity-types';
import { formatPrintDate } from '@/lib/date';
import type { resolveActivityVerifier } from '@/lib/activity-report-parameters';
import type { formatTaggedGpsPosition } from '@/lib/gps-accuracy';
import {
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

      <div className="paper-activity">
        <div className="paper-meta">
          <div><b>Customer Account #:</b> <span className="paper-tabular">{detPrim('accountNumber') ?? jo?.account_number ?? 'N/A'}</span></div>
          <div><b>Account Name:</b> {detPrim('accountName') ?? jo?.account_name ?? 'N/A'}</div>
          <div><b>Area / Station:</b> {areaObj ? `${areaObj.code}${areaObj.name ? ` (${areaObj.name})` : ''}` : 'N/A'}</div>
          <div><b>Block &amp; Lot / Site:</b> {act?.block_lot ?? jo?.block_lot ?? act?.site_or_well ?? 'N/A'}</div>
          <div><b>Meter Brand:</b> {detPrim('meterBrand') ?? 'N/A'}</div>
          <div><b>Serial #:</b> <span className="paper-tabular">{detPrim('meterSerialNumber') ?? 'N/A'}</span></div>
          <div><b>Size:</b> {detPrim('meterSize') ?? '1/2"'} ({detPrim('meterNature') ?? 'Old'})</div>
          <div><b>Test Type:</b> {detPrim('testNature') ?? 'Re-testing'} (Ref: {detPrim('refVolumeM3') ?? 0.01} m³)</div>
          {verifier && (
            <div className={gpsInfo ? undefined : 'paper-full'}>
              <b>Checked / Verified By:</b> {verifier.name}
              {verifier.reviewedAt ? ` (${fmtTs(verifier.reviewedAt)})` : ''}
            </div>
          )}
          {gpsInfo && (
            <div className={verifier ? 'paper-tabular' : 'paper-tabular paper-full'}>
              <b>GPS Position:</b>{' '}
              <a href={gpsInfo.mapUrl} target="_blank" rel="noreferrer" className="paper-map">
                {gpsInfo.coords}
              </a>{' '}
              ({gpsInfo.sourceLabel})
            </div>
          )}
        </div>

        <div>
          <PrintSectionHeader title="Volumetric Calibration Trials" />
          <table className="paper-table paper-table-large">
            <thead>
              <tr>
                <th>Test Stage</th>
                <th className="paper-number">Reading (m³)</th>
                <th className="paper-number">% Error (Allowed: ±5.00%)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Initial Reading</td>
                <td className="paper-number">{detPrim('initialReading') ?? '—'}</td>
                <td className="paper-number">—</td>
              </tr>
              <tr>
                <td>Trial 1 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
                <td className="paper-number">{detPrim('reading1') ?? '—'}</td>
                <td className="paper-number paper-strong">{detPrim('err1') !== null ? `${detPrim('err1')}%` : '—'}</td>
              </tr>
              <tr>
                <td>Trial 2 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
                <td className="paper-number">{detPrim('reading2') ?? '—'}</td>
                <td className="paper-number paper-strong">{detPrim('err2') !== null ? `${detPrim('err2')}%` : '—'}</td>
              </tr>
              <tr>
                <td>Trial 3 ({detPrim('refVolumeM3') ?? 0.01} m³)</td>
                <td className="paper-number">{detPrim('reading3') ?? '—'}</td>
                <td className="paper-number paper-strong">{detPrim('err3') !== null ? `${detPrim('err3')}%` : '—'}</td>
              </tr>
              <tr className="paper-total">
                <td colSpan={2}>
                  Average Volumetric Error &amp; Verdict
                </td>
                <td className="paper-number">
                  <span className="paper-meter-verdict">
                    {detPrim('avgErr') !== null && <span>{detPrim('avgErr')}%</span>}
                    <PrintStatusTag label={verdictLabel} tone={verdictTone} />
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {act?.notes && (
          <div className="paper-meter-note">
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
