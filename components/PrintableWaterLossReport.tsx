'use client';

import { useEffect } from 'react';
import type {
  WaterLossStatusFilter,
  WaterLossTabulation,
  WaterLossTypeFilter,
} from '@/lib/water-loss-tabulation';
import {
  REPORT_BORDER,
  REPORT_META_BOX_STYLE,
  REPORT_SECTION_BAR_STYLE,
  REPORT_TABLE_STYLE,
  REPORT_TD_STYLE,
  REPORT_TH_STYLE,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
} from '@/components/ReportSheetPrimitives';

export interface PrintableWaterLossReportProps {
  orgName: string;
  fromDate: string;
  toDate: string;
  typeFilter: WaterLossTypeFilter;
  locationFilter: string;
  statusFilter: WaterLossStatusFilter;
  tabulation: WaterLossTabulation;
  onClose: () => void;
}

function formatTypeFilterLabel(f: WaterLossTypeFilter): string {
  if (f === 'backwash') return 'Backwash Only';
  if (f === 'flushing') return 'Flushing Only';
  return 'All (Backwash & Flushing)';
}

function formatStatusFilterLabel(f: WaterLossStatusFilter): string {
  if (f === 'verified') return 'Verified Logs Only';
  if (f === 'unverified') return 'Unverified / Pending / Flagged';
  return 'All Review Statuses';
}

export default function PrintableWaterLossReport({
  orgName,
  fromDate,
  toDate,
  typeFilter,
  locationFilter,
  statusFilter,
  tabulation,
  onClose,
}: PrintableWaterLossReportProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const printedTs = formatReportPrintedTs(new Date().toISOString());
  const locLabel = locationFilter && locationFilter !== 'all' ? locationFilter : 'All Locations';
  const { totals } = tabulation;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Water Loss Tabulation Report"
      onClick={onClose}
      style={{ zIndex: 90 }}
    >
      <div
        className="modal-sheet bpwi-printable-sheet"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 880,
          width: '100%',
          background: '#ffffff',
          color: '#0f172a',
        }}
      >
        <style
          dangerouslySetInnerHTML={{
            __html: `
              @media print {
                body * { visibility: hidden !important; }
                .bpwi-printable-sheet, .bpwi-printable-sheet * { visibility: visible !important; }
                .bpwi-printable-sheet {
                  position: fixed !important;
                  left: 0 !important;
                  top: 0 !important;
                  width: 100% !important;
                  max-width: none !important;
                  max-height: none !important;
                  overflow: visible !important;
                  background: #ffffff !important;
                  color: #000000 !important;
                  box-shadow: none !important;
                  border: none !important;
                  padding: 6mm !important;
                  margin: 0 !important;
                  z-index: 9999 !important;
                }
                @page { size: portrait; margin: 10mm; }
              }
            `,
          }}
        />

        {/* Print Action Toolbar */}
        <div
          className="no-print"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            marginBottom: 14,
            paddingBottom: 10,
            borderBottom: '1px solid #cbd5e1',
          }}
        >
          <strong style={{ fontSize: 13.5, color: '#0f172a' }}>Water Loss Report Preview</strong>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
              Print / Save PDF
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <p className="report-scroll-hint no-print">
          Swipe sideways to see the whole sheet. Print / Save PDF gives the full page.
        </p>

        <div className="report-scroll">
          <div className="report-sheet" style={{ display: 'grid', gap: 14 }}>
            <ReportLetterhead
              orgName={orgName}
              eyebrow={orgName || 'BP Waterworks, Inc.'}
              title="WATER LOSS TABULATION REPORT"
              subtitle="MMF / Filter Backwash & Line Flushing Water Loss Summary"
              refCode={`WL · ${fromDate} to ${toDate}`}
              printedTs={printedTs}
            />

            <div style={REPORT_META_BOX_STYLE}>
              <div>
                <b>Reporting Period:</b> {fromDate} to {toDate}
              </div>
              <div>
                <b>Activity Filter:</b> {formatTypeFilterLabel(typeFilter)}
              </div>
              <div>
                <b>Location Filter:</b> {locLabel}
              </div>
              <div>
                <b>Review Status:</b> {formatStatusFilterLabel(statusFilter)}
              </div>
              <div>
                <b>Total Runs Logged:</b> {totals.totalRuns} ({totals.locationCount} location
                {totals.locationCount === 1 ? '' : 's'})
              </div>
              <div>
                <b>Total Water Loss:</b> {totals.totalVolumeM3.toFixed(2)} m³ (
                {Math.round(totals.totalVolumeM3 * 1000).toLocaleString()} L)
              </div>
            </div>

            {/* Highlight Totals Bar */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                border: REPORT_BORDER,
                background: '#f8fafc',
                fontSize: 11,
              }}
            >
              <div style={{ padding: '6px 10px', borderRight: REPORT_BORDER }}>
                <div style={{ color: '#475569', fontSize: 10 }}>Backwash Water Loss</div>
                <div style={{ fontWeight: 800, fontSize: 13 }}>
                  {totals.backwashVolumeM3.toFixed(2)} m³{' '}
                  <span style={{ fontWeight: 600, fontSize: 10.5, color: '#475569' }}>
                    ({totals.backwashRuns} run{totals.backwashRuns === 1 ? '' : 's'})
                  </span>
                </div>
              </div>
              <div style={{ padding: '6px 10px', borderRight: REPORT_BORDER }}>
                <div style={{ color: '#475569', fontSize: 10 }}>Flushing Water Loss</div>
                <div style={{ fontWeight: 800, fontSize: 13 }}>
                  {totals.flushingVolumeM3.toFixed(2)} m³{' '}
                  <span style={{ fontWeight: 600, fontSize: 10.5, color: '#475569' }}>
                    ({totals.flushingRuns} run{totals.flushingRuns === 1 ? '' : 's'})
                  </span>
                </div>
              </div>
              <div style={{ padding: '6px 10px' }}>
                <div style={{ color: '#475569', fontSize: 10 }}>Combined Total Water Loss</div>
                <div style={{ fontWeight: 800, fontSize: 13 }}>
                  {totals.totalVolumeM3.toFixed(2)} m³{' '}
                  <span style={{ fontWeight: 600, fontSize: 10.5, color: '#475569' }}>
                    ({totals.totalRuns} run{totals.totalRuns === 1 ? '' : 's'})
                  </span>
                </div>
              </div>
            </div>

            {/* Table 1: Summary by Location */}
            <div style={{ border: REPORT_BORDER }}>
              <div style={REPORT_SECTION_BAR_STYLE}>1. WATER LOSS SUMMARY BY LOCATION</div>
              <table style={REPORT_TABLE_STYLE}>
                <thead>
                  <tr>
                    <th style={REPORT_TH_STYLE}>Location / Site</th>
                    <th style={REPORT_TH_STYLE}>Station</th>
                    <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>BW Runs</th>
                    <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Backwash (m³)</th>
                    <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>FL Runs</th>
                    <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Flushing (m³)</th>
                    <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Total Runs</th>
                    <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Total Loss (m³)</th>
                    <th style={{ ...REPORT_TH_STYLE, textAlign: 'right', borderRight: 'none' }}>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {tabulation.byLocation.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ ...REPORT_TD_STYLE, borderRight: 'none', textAlign: 'center', color: '#475569' }}>
                        No Backwash or Flushing logs match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {tabulation.byLocation.map((loc) => (
                        <tr key={loc.locationKey}>
                          <td style={{ ...REPORT_TD_STYLE, fontWeight: 700 }}>{loc.location}</td>
                          <td style={REPORT_TD_STYLE}>{loc.areaCodes.join(', ') || '—'}</td>
                          <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{loc.backwashRuns}</td>
                          <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{loc.backwashVolumeM3.toFixed(2)}</td>
                          <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{loc.flushingRuns}</td>
                          <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{loc.flushingVolumeM3.toFixed(2)}</td>
                          <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{loc.totalRuns}</td>
                          <td style={{ ...REPORT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                            {loc.totalVolumeM3.toFixed(2)}
                          </td>
                          <td style={{ ...REPORT_TD_STYLE, textAlign: 'right', borderRight: 'none' }}>
                            {loc.sharePct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                      <tr style={{ background: '#f1f5f9', fontWeight: 800 }}>
                        <td style={REPORT_TD_STYLE}>GRAND TOTAL</td>
                        <td style={REPORT_TD_STYLE}>{totals.locationCount} loc</td>
                        <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{totals.backwashRuns}</td>
                        <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{totals.backwashVolumeM3.toFixed(2)}</td>
                        <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{totals.flushingRuns}</td>
                        <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{totals.flushingVolumeM3.toFixed(2)}</td>
                        <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{totals.totalRuns}</td>
                        <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{totals.totalVolumeM3.toFixed(2)}</td>
                        <td style={{ ...REPORT_TD_STYLE, textAlign: 'right', borderRight: 'none' }}>
                          {totals.totalVolumeM3 > 0 ? '100.0%' : '0.0%'}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>

            {/* Table 2: Detailed Logs */}
            <div style={{ border: REPORT_BORDER }}>
              <div style={REPORT_SECTION_BAR_STYLE}>2. DETAILED BACKWASH &amp; FLUSHING LOGS</div>
              <table style={REPORT_TABLE_STYLE}>
                <thead>
                  <tr>
                    <th style={REPORT_TH_STYLE}>Date</th>
                    <th style={REPORT_TH_STYLE}>Type</th>
                    <th style={REPORT_TH_STYLE}>Location / Site</th>
                    <th style={REPORT_TH_STYLE}>Station</th>
                    <th style={REPORT_TH_STYLE}>Lead Operator</th>
                    <th style={REPORT_TH_STYLE}>Method / Basis</th>
                    <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Volume (m³)</th>
                    <th style={{ ...REPORT_TH_STYLE, borderRight: 'none' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tabulation.entries.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ ...REPORT_TD_STYLE, borderRight: 'none', textAlign: 'center', color: '#475569' }}>
                        No detailed entries to display.
                      </td>
                    </tr>
                  ) : (
                    <>
                      {tabulation.entries.map((entry) => (
                        <tr key={entry.id}>
                          <td style={{ ...REPORT_TD_STYLE, whiteSpace: 'nowrap' }}>{entry.activityDate}</td>
                          <td style={REPORT_TD_STYLE}>{entry.typeLabel}</td>
                          <td style={{ ...REPORT_TD_STYLE, fontWeight: 700 }}>{entry.location}</td>
                          <td style={REPORT_TD_STYLE}>{entry.areaCode}</td>
                          <td style={REPORT_TD_STYLE}>{entry.leadOperatorName}</td>
                          <td style={REPORT_TD_STYLE}>
                            {entry.methodLabel}
                            {entry.basisDetail ? (
                              <div style={{ fontSize: 9.5, color: '#475569' }}>{entry.basisDetail}</div>
                            ) : null}
                          </td>
                          <td style={{ ...REPORT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                            {entry.volumeM3 !== null ? entry.volumeM3.toFixed(2) : '—'}
                          </td>
                          <td style={{ ...REPORT_TD_STYLE, borderRight: 'none', textTransform: 'capitalize' }}>
                            {entry.status}
                            {entry.verifiedByName ? ` (${entry.verifiedByName})` : ''}
                          </td>
                        </tr>
                      ))}
                      <tr style={{ background: '#f1f5f9', fontWeight: 800 }}>
                        <td colSpan={6} style={REPORT_TD_STYLE}>
                          FILTERED TOTAL ({totals.totalRuns} run{totals.totalRuns === 1 ? '' : 's'})
                        </td>
                        <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{totals.totalVolumeM3.toFixed(2)}</td>
                        <td style={{ ...REPORT_TD_STYLE, borderRight: 'none' }} />
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>

            <ReportSignatureGrid
              entries={[
                { roleTitle: 'Prepared By', subtitle: 'Signature over Printed Name / Date' },
                { roleTitle: 'Checked & Verified By', subtitle: 'Operations Supervisor / Department Head' },
              ]}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
