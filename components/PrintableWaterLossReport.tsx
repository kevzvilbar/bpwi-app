'use client';

import type {
  WaterLossStatusFilter,
  WaterLossTabulation,
  WaterLossTypeFilter,
} from '@/lib/water-loss-tabulation';
import { formatPrintDate } from '@/lib/date';
import { buildPrintDocumentTitle } from '@/lib/print-document';
import PrintableDocumentShell from '@/components/PrintableDocumentShell';
import {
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
  PrintStatusTag,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
  type PrintStatusTone,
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
  const printedTs = formatReportPrintedTs(new Date().toISOString());
  const locLabel = locationFilter && locationFilter !== 'all' ? locationFilter : 'All Locations';
  const { totals } = tabulation;

  const documentTitle = buildPrintDocumentTitle([
    'BPWI_Water_Loss',
    fromDate,
    'to',
    toDate,
    locLabel !== 'All Locations' ? locLabel : null,
  ]);

  return (
    <PrintableDocumentShell
      ariaLabel="Printable Water Loss Tabulation Report"
      previewTitle="Water Loss Report Preview"
      documentTitle={documentTitle}
      pagePreset="a4-portrait"
      maxWidth={880}
      scrollHint="Swipe sideways to see the whole sheet. Print / Save PDF gives the full page."
      sheetStyle={{ display: 'grid', gap: 14 }}
      onClose={onClose}
    >
      <ReportLetterhead
        variant="calm"
        orgName={orgName}
        eyebrow={orgName || 'BP Waterworks, Inc.'}
        title="WATER LOSS TABULATION REPORT"
        subtitle="MMF / Filter Backwash & Line Flushing Water Loss Summary"
        refCode="BPWI · Water Loss"
        dateLabel={`${formatPrintDate(fromDate)} – ${formatPrintDate(toDate)}`}
        printedTs={printedTs}
      />

      <div style={PRINT_META_GRID_STYLE}>
        <div>
          <b>Reporting Period:</b> {formatPrintDate(fromDate)} – {formatPrintDate(toDate)}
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
        <div style={{ fontVariantNumeric: 'tabular-nums' }}>
          <b>Total Runs Logged:</b> {totals.totalRuns} ({totals.locationCount} location
          {totals.locationCount === 1 ? '' : 's'})
        </div>
        <div style={{ fontVariantNumeric: 'tabular-nums' }}>
          <b>Total Water Loss:</b> {totals.totalVolumeM3.toFixed(2)} m³ (
          {Math.round(totals.totalVolumeM3 * 1000).toLocaleString()} L)
        </div>
      </div>

      {/* Highlight Totals Bar */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, 1fr)',
          border: PRINT_HAIRLINE,
          borderRadius: 6,
          background: PRINT_SURFACE_TINT,
          fontSize: 11,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <div style={{ padding: '8px 12px', borderRight: PRINT_HAIRLINE }}>
          <div style={{ color: PRINT_MUTED, fontSize: 10 }}>Backwash Water Loss</div>
          <div style={{ fontWeight: 700, fontSize: 13.5, color: PRINT_NAVY }}>
            {totals.backwashVolumeM3.toFixed(2)} m³{' '}
            <span style={{ fontWeight: 600, fontSize: 10.5, color: PRINT_MUTED }}>
              ({totals.backwashRuns} run{totals.backwashRuns === 1 ? '' : 's'})
            </span>
          </div>
        </div>
        <div style={{ padding: '8px 12px', borderRight: PRINT_HAIRLINE }}>
          <div style={{ color: PRINT_MUTED, fontSize: 10 }}>Flushing Water Loss</div>
          <div style={{ fontWeight: 700, fontSize: 13.5, color: PRINT_NAVY }}>
            {totals.flushingVolumeM3.toFixed(2)} m³{' '}
            <span style={{ fontWeight: 600, fontSize: 10.5, color: PRINT_MUTED }}>
              ({totals.flushingRuns} run{totals.flushingRuns === 1 ? '' : 's'})
            </span>
          </div>
        </div>
        <div style={{ padding: '8px 12px' }}>
          <div style={{ color: PRINT_MUTED, fontSize: 10 }}>Combined Total Water Loss</div>
          <div style={{ fontWeight: 700, fontSize: 13.5, color: PRINT_NAVY }}>
            {totals.totalVolumeM3.toFixed(2)} m³{' '}
            <span style={{ fontWeight: 600, fontSize: 10.5, color: PRINT_MUTED }}>
              ({totals.totalRuns} run{totals.totalRuns === 1 ? '' : 's'})
            </span>
          </div>
        </div>
      </div>

      {/* Table 1: Summary by Location */}
      <div>
        <PrintSectionHeader title="1. WATER LOSS SUMMARY BY LOCATION" />
        <table style={PRINT_TABLE_STYLE}>
          <thead>
            <tr>
              <th style={PRINT_TH_STYLE}>Location / Site</th>
              <th style={PRINT_TH_STYLE}>Station</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>BW Runs</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Backwash (m³)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>FL Runs</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Flushing (m³)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Total Runs</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Total Loss (m³)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Share</th>
            </tr>
          </thead>
          <tbody>
            {tabulation.byLocation.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ ...PRINT_TD_STYLE, textAlign: 'center', color: PRINT_MUTED }}>
                  No Backwash or Flushing logs match the selected filters.
                </td>
              </tr>
            ) : (
              <>
                {tabulation.byLocation.map((loc) => (
                  <tr key={loc.locationKey}>
                    <td style={{ ...PRINT_TD_STYLE, fontWeight: 700 }}>{loc.location}</td>
                    <td style={PRINT_TD_STYLE}>{loc.areaCodes.join(', ') || '—'}</td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{loc.backwashRuns}</td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{loc.backwashVolumeM3.toFixed(2)}</td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{loc.flushingRuns}</td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{loc.flushingVolumeM3.toFixed(2)}</td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{loc.totalRuns}</td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                      {loc.totalVolumeM3.toFixed(2)}
                    </td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                      {loc.sharePct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
                <tr style={{ background: PRINT_SURFACE_TINT, fontWeight: 700 }}>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, color: PRINT_NAVY }}>GRAND TOTAL</td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, color: PRINT_NAVY }}>{totals.locationCount} loc</td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>{totals.backwashRuns}</td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>{totals.backwashVolumeM3.toFixed(2)}</td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>{totals.flushingRuns}</td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>{totals.flushingVolumeM3.toFixed(2)}</td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>{totals.totalRuns}</td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>{totals.totalVolumeM3.toFixed(2)}</td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>
                    {totals.totalVolumeM3 > 0 ? '100.0%' : '0.0%'}
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>

      {/* Table 2: Detailed Logs */}
      <div>
        <PrintSectionHeader title="2. DETAILED BACKWASH & FLUSHING LOGS" />
        <table style={PRINT_TABLE_STYLE}>
          <thead>
            <tr>
              <th style={PRINT_TH_STYLE}>Date</th>
              <th style={PRINT_TH_STYLE}>Type</th>
              <th style={PRINT_TH_STYLE}>Location / Site</th>
              <th style={PRINT_TH_STYLE}>Station</th>
              <th style={PRINT_TH_STYLE}>Lead Operator</th>
              <th style={PRINT_TH_STYLE}>Method / Basis</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Volume (m³)</th>
              <th style={PRINT_TH_STYLE}>Status</th>
            </tr>
          </thead>
          <tbody>
            {tabulation.entries.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ ...PRINT_TD_STYLE, textAlign: 'center', color: PRINT_MUTED }}>
                  No detailed entries to display.
                </td>
              </tr>
            ) : (
              <>
                {tabulation.entries.map((entry) => {
                  const tone: PrintStatusTone =
                    entry.status === 'verified' ? 'ok' : entry.status === 'flagged' ? 'danger' : 'info';
                  const statusText = `${entry.status.charAt(0).toUpperCase()}${entry.status.slice(1)}${entry.verifiedByName ? ` (${entry.verifiedByName})` : ''}`;
                  return (
                    <tr key={entry.id}>
                      <td style={{ ...PRINT_TD_STYLE, whiteSpace: 'nowrap', color: PRINT_INK }}>{formatPrintDate(entry.activityDate)}</td>
                      <td style={PRINT_TD_STYLE}>{entry.typeLabel}</td>
                      <td style={{ ...PRINT_TD_STYLE, fontWeight: 700 }}>{entry.location}</td>
                      <td style={PRINT_TD_STYLE}>{entry.areaCode}</td>
                      <td style={PRINT_TD_STYLE}>{entry.leadOperatorName}</td>
                      <td style={PRINT_TD_STYLE}>
                        {entry.methodLabel}
                        {entry.basisDetail ? (
                          <div style={{ fontSize: 9.5, color: PRINT_MUTED }}>{entry.basisDetail}</div>
                        ) : null}
                      </td>
                      <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                        {entry.volumeM3 !== null ? entry.volumeM3.toFixed(2) : '—'}
                      </td>
                      <td style={PRINT_TD_STYLE}>
                        <PrintStatusTag label={statusText} tone={tone} />
                      </td>
                    </tr>
                  );
                })}
                <tr style={{ background: PRINT_SURFACE_TINT, fontWeight: 700 }}>
                  <td colSpan={6} style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, color: PRINT_NAVY }}>
                    FILTERED TOTAL ({totals.totalRuns} run{totals.totalRuns === 1 ? '' : 's'})
                  </td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY, textAlign: 'right', color: PRINT_NAVY }}>
                    {totals.totalVolumeM3.toFixed(2)}
                  </td>
                  <td style={{ ...PRINT_TD_STYLE, borderBottom: PRINT_RULE_NAVY }} />
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>

      <ReportSignatureGrid
        variant="calm"
        entries={[
          { roleTitle: 'Prepared By', subtitle: 'Signature over Printed Name / Date' },
          { roleTitle: 'Checked & Verified By', subtitle: 'Operations Supervisor / Department Head' },
        ]}
      />
    </PrintableDocumentShell>
  );
}
