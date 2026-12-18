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
      stacked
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

      <div className="paper-meta">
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
        <div className="paper-tabular">
          <b>Total Runs Logged:</b> {totals.totalRuns} ({totals.locationCount} location
          {totals.locationCount === 1 ? '' : 's'})
        </div>
        <div className="paper-tabular">
          <b>Total Water Loss:</b> {totals.totalVolumeM3.toFixed(2)} m³ (
          {Math.round(totals.totalVolumeM3 * 1000).toLocaleString()} L)
        </div>
      </div>

      {/* Highlight Totals Bar */}
      <div className="paper-summary">
        <div className="paper-metric">
          <div className="paper-metric-label">Backwash Water Loss</div>
          <div className="paper-metric-value">
            {totals.backwashVolumeM3.toFixed(2)} m³{' '}
            <span className="paper-metric-count">
              ({totals.backwashRuns} run{totals.backwashRuns === 1 ? '' : 's'})
            </span>
          </div>
        </div>
        <div className="paper-metric">
          <div className="paper-metric-label">Flushing Water Loss</div>
          <div className="paper-metric-value">
            {totals.flushingVolumeM3.toFixed(2)} m³{' '}
            <span className="paper-metric-count">
              ({totals.flushingRuns} run{totals.flushingRuns === 1 ? '' : 's'})
            </span>
          </div>
        </div>
        <div className="paper-metric">
          <div className="paper-metric-label">Combined Total Water Loss</div>
          <div className="paper-metric-value">
            {totals.totalVolumeM3.toFixed(2)} m³{' '}
            <span className="paper-metric-count">
              ({totals.totalRuns} run{totals.totalRuns === 1 ? '' : 's'})
            </span>
          </div>
        </div>
      </div>

      {/* Table 1: Summary by Location */}
      <div>
        <PrintSectionHeader title="1. WATER LOSS SUMMARY BY LOCATION" />
        <table className="paper-table">
          <thead>
            <tr>
              <th>Location / Site</th>
              <th>Station</th>
              <th className="paper-number">BW Runs</th>
              <th className="paper-number">Backwash (m³)</th>
              <th className="paper-number">FL Runs</th>
              <th className="paper-number">Flushing (m³)</th>
              <th className="paper-number">Total Runs</th>
              <th className="paper-number">Total Loss (m³)</th>
              <th className="paper-number">Share</th>
            </tr>
          </thead>
          <tbody>
            {tabulation.byLocation.length === 0 ? (
              <tr>
                <td colSpan={9} className="paper-center paper-muted">
                  No Backwash or Flushing logs match the selected filters.
                </td>
              </tr>
            ) : (
              <>
                {tabulation.byLocation.map((loc) => (
                  <tr key={loc.locationKey}>
                    <td className="paper-strong">{loc.location}</td>
                    <td>{loc.areaCodes.join(', ') || '—'}</td>
                    <td className="paper-number">{loc.backwashRuns}</td>
                    <td className="paper-number">{loc.backwashVolumeM3.toFixed(2)}</td>
                    <td className="paper-number">{loc.flushingRuns}</td>
                    <td className="paper-number">{loc.flushingVolumeM3.toFixed(2)}</td>
                    <td className="paper-number">{loc.totalRuns}</td>
                    <td className="paper-number paper-strong">
                      {loc.totalVolumeM3.toFixed(2)}
                    </td>
                    <td className="paper-number">
                      {loc.sharePct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
                <tr className="paper-total">
                  <td className="paper-heading">GRAND TOTAL</td>
                  <td className="paper-heading">{totals.locationCount} loc</td>
                  <td className="paper-number paper-heading">{totals.backwashRuns}</td>
                  <td className="paper-number paper-heading">{totals.backwashVolumeM3.toFixed(2)}</td>
                  <td className="paper-number paper-heading">{totals.flushingRuns}</td>
                  <td className="paper-number paper-heading">{totals.flushingVolumeM3.toFixed(2)}</td>
                  <td className="paper-number paper-heading">{totals.totalRuns}</td>
                  <td className="paper-number paper-heading">{totals.totalVolumeM3.toFixed(2)}</td>
                  <td className="paper-number paper-heading">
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
        <table className="paper-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Location / Site</th>
              <th>Station</th>
              <th>Lead Operator</th>
              <th>Method / Basis</th>
              <th className="paper-number">Volume (m³)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {tabulation.entries.length === 0 ? (
              <tr>
                <td colSpan={8} className="paper-center paper-muted">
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
                      <td className="paper-date">{formatPrintDate(entry.activityDate)}</td>
                      <td>{entry.typeLabel}</td>
                      <td className="paper-strong">{entry.location}</td>
                      <td>{entry.areaCode}</td>
                      <td>{entry.leadOperatorName}</td>
                      <td>
                        {entry.methodLabel}
                        {entry.basisDetail ? (
                          <div className="paper-basis">{entry.basisDetail}</div>
                        ) : null}
                      </td>
                      <td className="paper-number paper-strong">
                        {entry.volumeM3 !== null ? entry.volumeM3.toFixed(2) : '—'}
                      </td>
                      <td>
                        <PrintStatusTag label={statusText} tone={tone} />
                      </td>
                    </tr>
                  );
                })}
                <tr className="paper-total">
                  <td colSpan={6} className="paper-heading">
                    FILTERED TOTAL ({totals.totalRuns} run{totals.totalRuns === 1 ? '' : 's'})
                  </td>
                  <td className="paper-number paper-heading">
                    {totals.totalVolumeM3.toFixed(2)}
                  </td>
                  <td />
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
