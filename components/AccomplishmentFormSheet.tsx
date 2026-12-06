'use client';

import {
  TECHNICAL_COLUMNS,
  PROJECT_COLUMNS,
  FORM_CODE,
  FORM_REV,
  FORM_TITLE,
  FORM_FOOTER_NOTE,
  type AccomplishmentEntry,
} from '@/lib/accomplishment-form';

import { SamplePrintWatermark } from '@/components/SampleBadge';

interface Props {
  reportDate: string;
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

function formatLongDate(isoDate: string): string {
  if (!isoDate) return '';
  const d = new Date(`${isoDate}T00:00:00+08:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(d).toUpperCase();
}

export default function AccomplishmentFormSheet({
  reportDate,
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

  return (
    <>
      {!hideScrollHint && (
        <p className="report-scroll-hint no-print">Swipe horizontally to inspect the full BPEMS-F-002 form.</p>
      )}
      <div
        className="bpems-sheet-wrap"
        style={{ overflowX: 'auto', minWidth: 0, maxWidth: '100%', WebkitOverflowScrolling: 'touch' }}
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
        className="bpems-sheet"
        style={{
          background: '#ffffff',
          color: '#0f172a',
          padding: '14px 16px 12px',
          border: '1px solid #cbd5e1',
          borderRadius: 6,
          minWidth: 1080,
          boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 8 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/bpwi-logo.svg" alt="BPWI Logo" style={{ width: 52, height: 36, objectFit: 'contain' }} />
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: '0.02em', color: '#0f172a' }}>
              {FORM_TITLE}
            </div>
            <div style={{ fontSize: 11, fontWeight: 700, marginTop: 2 }}>
              DATE:{' '}
              <span style={{ borderBottom: '1px solid #0f172a', padding: '0 24px 1px 6px', display: 'inline-block', minWidth: 170 }}>
                {formatLongDate(reportDate)}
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
            <col style={{ width: '4.4%' }} />
            {/* LOCATION: PROJECT, PH, BLK, LOT (12.8% total) */}
            <col style={{ width: '5.6%' }} />
            <col style={{ width: '2.4%' }} />
            <col style={{ width: '2.4%' }} />
            <col style={{ width: '2.4%' }} />
            {/* TIME: STARTED, FINISHED (9.6% total) */}
            <col style={{ width: '4.8%' }} />
            <col style={{ width: '4.8%' }} />
            {/* REMARKS (25.6% total -> 100.0% sum) */}
            <col style={{ width: '25.6%' }} />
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
              <tr key={row.id} style={{ height: 22 }}>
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
                <td style={{ textAlign: 'center', fontWeight: 700 }}>
                  {!row.column_id ? row.others_specify : ''}
                </td>
                <td style={{ textAlign: 'center' }}>{row.location_project}</td>
                <td style={{ textAlign: 'center' }}>{row.location_ph}</td>
                <td style={{ textAlign: 'center' }}>{row.location_blk}</td>
                <td style={{ textAlign: 'center' }}>{row.location_lot}</td>
                <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{row.time_started}</td>
                <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>{row.time_finished}</td>
                <td style={{ textAlign: 'left', paddingLeft: 5 }}>{row.remarks}</td>
              </tr>
            ))}
            {emptyRows.map((_, idx) => (
              <tr key={`empty-${idx}`} style={{ height: 20 }}>
                {Array.from({ length: 22 }).map((__, cIdx) => (
                  <td key={cIdx}>&nbsp;</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Footer Note */}
        <div style={{ fontSize: 7.5, fontWeight: 600, marginTop: 4, lineHeight: 1.3, color: '#1e293b' }}>
          {FORM_FOOTER_NOTE}
        </div>

        {/* Sign-offs & Form Code */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginTop: 18, fontSize: 10 }}>
          <div style={{ width: 265 }}>
            <div style={{ fontWeight: 600, marginBottom: preparedSignatureUrl || checkedSignatureUrl ? 4 : 14 }}>Prepared by:</div>
            {(preparedSignatureUrl || checkedSignatureUrl) && (
              <div style={{ height: 30, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', marginBottom: 2 }}>
                {preparedSignatureUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preparedSignatureUrl}
                    alt={`${preparedByName || 'Prepared by'} signature`}
                    style={{ maxHeight: 28, maxWidth: 190, objectFit: 'contain' }}
                  />
                )}
              </div>
            )}
            <div style={{ borderBottom: '1px solid #0f172a', paddingBottom: 2, fontWeight: 700, textTransform: 'uppercase', minHeight: 16, lineHeight: 1.3 }}>
              {preparedByName || '\u00A0'}
            </div>
            <div style={{ fontSize: 9, color: '#475569', marginTop: 2 }}>
              {preparedByTitle || 'Project & Maintenance Staff'}
              {submittedAt ? ` · Sent ${new Date(submittedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}
            </div>
          </div>

          <div style={{ width: 265 }}>
            <div style={{ fontWeight: 600, marginBottom: preparedSignatureUrl || checkedSignatureUrl ? 4 : 14 }}>Checked by:</div>
            {(preparedSignatureUrl || checkedSignatureUrl) && (
              <div style={{ height: 30, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', marginBottom: 2 }}>
                {checkedSignatureUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={checkedSignatureUrl}
                    alt={`${checkedByName || 'Checked by'} signature`}
                    style={{ maxHeight: 28, maxWidth: 190, objectFit: 'contain' }}
                  />
                )}
              </div>
            )}
            <div style={{ borderBottom: '1px solid #0f172a', paddingBottom: 2, fontWeight: 700, textTransform: 'uppercase', minHeight: 16, lineHeight: 1.3 }}>
              {checkedByName || '\u00A0'}
            </div>
            <div style={{ fontSize: 9, color: '#475569', marginTop: 2 }}>
              {checkedByTitle || 'Project Head/Technical Head'}
              {checkedAt ? ` · Checked ${new Date(checkedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}
            </div>
          </div>

          <div style={{ textAlign: 'right', fontSize: 8.5, color: '#475569', lineHeight: 1.3, alignSelf: 'flex-end' }}>
            <div style={{ fontWeight: 700 }}>{FORM_CODE}</div>
            <div>{FORM_REV}</div>
          </div>
        </div>
      </div>
      </div>
    </>
  );
}
