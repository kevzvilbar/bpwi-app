'use client';

import Image from 'next/image';
import {
  TECHNICAL_COLUMNS,
  PROJECT_COLUMNS,
  FORM_CODE,
  FORM_REV,
  FORM_TITLE,
  FORM_FOOTER_NOTE,
  type AccomplishmentEntry,
} from '@/lib/accomplishment-form';
import {
  formatReportSheetDateHeader,
  type ShiftTypeWindowInput,
} from '@/lib/accomplishment-shift-window';

import { SamplePrintWatermark } from '@/components/SampleBadge';
import { RawImage } from '@/components/ui/RawImage';

interface Props {
  reportDate: string;
  shift?: ShiftTypeWindowInput | null;
  entries: AccomplishmentEntry[];
  preparedByName: string;
  preparedByTitle: string;
  preparedSignatureUrl?: string | null;
  checkedByName?: string | null;
  checkedByTitle?: string | null;
  checkedSignatureUrl?: string | null;
  status?: 'draft' | 'submitted' | 'checked' | 'returned';
  submittedAt?: string | null;
  checkedAt?: string | null;
  isSample?: boolean;
  minRows?: number;
  hideScrollHint?: boolean;
}

export default function AccomplishmentFormSheet({
  reportDate,
  shift = null,
  entries,
  preparedByName,
  preparedByTitle,
  preparedSignatureUrl = null,
  checkedByName,
  checkedByTitle,
  checkedSignatureUrl = null,
  status,
  submittedAt,
  checkedAt,
  isSample,
  minRows = 14,
  hideScrollHint = false,
}: Props) {
  const paddedCount = Math.max(0, minRows - entries.length);
  const emptyRows = Array.from({ length: paddedCount });
  const formattedHeaderDate = formatReportSheetDateHeader(reportDate, shift);

  return (
    <>
      {!hideScrollHint && (
        <p className="report-scroll-hint no-print">Swipe horizontally to inspect the full BPEMS-F-002 form.</p>
      )}
      <div
        className="bpems-sheet-wrap x-085b0d"
      >
        {isSample && <SamplePrintWatermark />}
      <style>{`
        @media print {
          @page { size: landscape; margin: 8mm; }
          .bpems-sheet-wrap { overflow: visible !important; }
          .bpems-sheet { box-shadow: none !important; border: none !important; width: 100% !important; min-width: 0 !important; padding: 0 !important; }
        }
        .bpems-table {
          width: 100%;
          border-collapse: collapse;
          table-layout: fixed;
          font-family: Arial, Helvetica, sans-serif;
          color: #0f172a;
        }
        .bpems-table th, .bpems-table td {
          border: 1px solid #334155;
          padding: 2px 3px;
          font-size: 9.5px;
          line-height: 1.2;
          vertical-align: middle;
        }
        .bpems-table thead th {
          background: #f1f5f9;
          font-weight: 700;
          text-align: center;
          color: #0f172a;
        }
        .bpems-subhdr {
          font-size: 6.5px !important;
          letter-spacing: -0.02em;
          line-height: 1.15;
          word-break: normal;
          overflow-wrap: normal;
          hyphens: none;
          height: 30px;
          padding: 3px 2px !important;
        }
        .bpems-chk {
          text-align: center;
          font-weight: 700;
          font-size: 11px !important;
        }
      `}</style>

      <div
        className="bpems-sheet x-cba814"
      >
        {/* Header */}
        <div className="x-07cf17">
          <Image src="/bpwi-logo.svg" alt="BPWI Logo" className="bpems-logo" width={52} height={36} unoptimized loading="eager" />
          <div>
            <div className="x-e2e440">
              {FORM_TITLE}
            </div>
            <div className="x-bf59dd">
              DATE:{' '}
              <span className="x-5a7ba0">
                {formattedHeaderDate}
              </span>
            </div>
          </div>
          {status && (
            <div style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: status === 'checked' ? '#15803d' : status === 'submitted' ? '#0369a1' : status === 'returned' ? '#b91c1c' : '#64748b' }}>
              {status === 'checked' ? '✓ CHECKED BY HEAD' : status === 'submitted' ? 'SUBMITTED FOR REVIEW' : status === 'returned' ? 'RETURNED FOR REVISION' : 'DRAFT'}
            </div>
          )}
        </div>

        {/* Exact BPEMS-F-002 Table */}
        <table className="bpems-table">
          <colgroup>
            {/* 7 TECHNICAL columns (27.8% total) */}
            {['3.5%', '4.3%', '3.8%', '4.0%', '3.8%', '4.8%', '3.6%'].map((w, i) => (
              <col key={`tech-${i}`} style={{ width: w }} />
            ))}
            {/* 7 PROJECT columns (19.8% total) */}
            {['2.5%', '2.5%', '2.8%', '3.0%', '3.0%', '2.8%', '3.2%'].map((w, i) => (
              <col key={`proj-${i}`} style={{ width: w }} />
            ))}
            {/* OTHERS (SPECIFY) */}
            <col className="x-449d09" />
            {/* LOCATION: PROJECT, PH, BLK, LOT (12.8% total) */}
            <col className="x-ccdc8e" />
            <col className="x-4d5a0a" />
            <col className="x-4d5a0a" />
            <col className="x-4d5a0a" />
            {/* TIME: STARTED, FINISHED (9.6% total) */}
            <col className="x-d1a0bc" />
            <col className="x-d1a0bc" />
            {/* REMARKS (25.6% total -> 100.0% sum) */}
            <col className="x-73e394" />
          </colgroup>
          <thead>
            <tr>
              <th colSpan={7}>TECHNICAL</th>
              <th colSpan={7}>PROJECT</th>
              <th rowSpan={2} className="bpems-subhdr">OTHERS (SPECIFY)</th>
              <th colSpan={4}>LOCATION</th>
              <th colSpan={2}>TIME</th>
              <th rowSpan={2}>REMARKS</th>
            </tr>
            <tr>
              {TECHNICAL_COLUMNS.map((c) => (
                <th key={c.id} className="bpems-subhdr">{c.label}</th>
              ))}
              {PROJECT_COLUMNS.map((c) => (
                <th key={c.id} className="bpems-subhdr">{c.label}</th>
              ))}
              <th className="bpems-subhdr">PROJECT</th>
              <th className="bpems-subhdr">PH</th>
              <th className="bpems-subhdr">BLK</th>
              <th className="bpems-subhdr">LOT</th>
              <th className="bpems-subhdr">STARTED</th>
              <th className="bpems-subhdr">FINISHED</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((row) => (
              <tr key={row.id} className="x-547fc9">
                {TECHNICAL_COLUMNS.map((c) => (
                  <td key={c.id} className="bpems-chk">
                    {row.column_id === c.id ? '✓' : ''}
                  </td>
                ))}
                {PROJECT_COLUMNS.map((c) => (
                  <td key={c.id} className="bpems-chk">
                    {row.column_id === c.id ? '✓' : ''}
                  </td>
                ))}
                <td className="x-7ffe60">
                  {!row.column_id ? row.others_specify : ''}
                </td>
                <td className="x-72a68a">{row.location_project}</td>
                <td className="x-72a68a">{row.location_ph}</td>
                <td className="x-72a68a">{row.location_blk}</td>
                <td className="x-72a68a">{row.location_lot}</td>
                <td className="x-c34001">{row.time_started}</td>
                <td className="x-c34001">{row.time_finished}</td>
                <td className="x-2f8bbe">{row.remarks}</td>
              </tr>
            ))}
            {emptyRows.map((_, idx) => (
              <tr key={`empty-${idx}`} className="x-36f18c">
                {Array.from({ length: 22 }).map((__, cIdx) => (
                  <td key={cIdx}>&nbsp;</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Footer Note */}
        <div className="x-30b71b">
          {FORM_FOOTER_NOTE}
        </div>

        {/* Sign-offs & Form Code */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginTop: 18, fontSize: 10 }}>
          <div style={{ width: 265 }}>
            <div className={preparedSignatureUrl || checkedSignatureUrl ? 'x-3c3c77' : 'x-f7dd58'}>Prepared by:</div>
            {(preparedSignatureUrl || checkedSignatureUrl) && (
              <div style={{ height: 30, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', marginBottom: 2 }}>
                {preparedSignatureUrl && (
                  <RawImage
                    src={preparedSignatureUrl}
                    alt={`${preparedByName || 'Prepared by'} signature`}
                    className="x-4c17c7"
                  />
                )}
              </div>
            )}
            <div className="x-a7e8e2">
              {preparedByName || '\u00A0'}
            </div>
            <div className="x-745d97">
              {preparedByTitle || 'Project & Maintenance Staff'}
              {submittedAt ? ` · Sent ${new Date(submittedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}
            </div>
          </div>

          <div style={{ width: 265 }}>
            <div className={preparedSignatureUrl || checkedSignatureUrl ? 'x-3c3c77' : 'x-f7dd58'}>Checked by:</div>
            {(preparedSignatureUrl || checkedSignatureUrl) && (
              <div style={{ height: 30, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', marginBottom: 2 }}>
                {checkedSignatureUrl && (
                  <RawImage
                    src={checkedSignatureUrl}
                    alt={`${checkedByName || 'Checked by'} signature`}
                    className="x-4c17c7"
                  />
                )}
              </div>
            )}
            <div className="x-a7e8e2">
              {checkedByName || '\u00A0'}
            </div>
            <div className="x-745d97">
              {checkedByTitle || 'Project Head/Technical Head'}
              {checkedAt ? ` · Checked ${new Date(checkedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}
            </div>
          </div>

          <div className="x-e2b654">
            <div className="x-42acb6">{FORM_CODE}</div>
            <div>{FORM_REV}</div>
          </div>
        </div>
      </div>
      </div>
    </>
  );
}
