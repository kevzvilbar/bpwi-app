'use client';

import { formatPhp, type PaviaPlantSummary } from '@/lib/pavia-plant-ops';
import { buildPrintDocumentTitle } from '@/lib/print-document';
import PrintableDocumentShell from '@/components/PrintableDocumentShell';
import {
  REPORT_META_BOX_STYLE,
  REPORT_SECTION_BAR_STYLE,
  REPORT_TABLE_STYLE,
  REPORT_TD_STYLE,
  REPORT_TH_STYLE,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
} from '@/components/ReportSheetPrimitives';

export interface PrintablePaviaPlantReportProps {
  orgName: string;
  fromDate: string;
  toDate: string;
  canManageCosts: boolean;
  summary: PaviaPlantSummary;
  onClose: () => void;
}

export default function PrintablePaviaPlantReport({
  orgName,
  fromDate,
  toDate,
  canManageCosts,
  summary,
  onClose,
}: PrintablePaviaPlantReportProps) {
  const printedTs = formatReportPrintedTs(new Date().toISOString());
  const { totals, compliance } = summary;
  const documentTitle = buildPrintDocumentTitle(['BPWI_Pavia_Plant_Ops', fromDate, toDate]);

  const activeDays = summary.days.filter(
    (d) =>
      d.reading !== null ||
      d.pacKg > 0 ||
      d.polymerKg > 0 ||
      d.chlorineGranKg > 0 ||
      d.chlorineLiqL > 0 ||
      d.backwashM3 > 0 ||
      d.newBagFilters > 0 ||
      d.washedBagFilters > 0,
  );

  const fmt = (n: number | null | undefined, dec = 1) =>
    n === null || n === undefined || !Number.isFinite(n) ? '—' : n.toFixed(dec);

  return (
    <PrintableDocumentShell
      documentTitle={documentTitle}
      ariaLabel="Printable Pavia Plant Operations Report"
      previewTitle="Pavia Plant Daily Operations Report"
      pagePreset="a4-landscape"
      maxWidth={1020}
      scrollHint="Swipe sideways to see the whole sheet. Print / Save PDF gives the full page."
      sheetStyle={{ display: 'grid', gap: 14 }}
      onClose={onClose}
    >
      <ReportLetterhead
        orgName={orgName}
        eyebrow={orgName || 'BP Waterworks, Inc.'}
        title="PAVIA WATER TREATMENT PLANT — DAILY OPERATIONS REPORT"
        subtitle={
          canManageCosts
            ? 'Meters, Water Balance, Chemical Dosing, Backwash, 5 µm Bag Filters & Daily Production Cost'
            : 'Meters, Water Balance, Chemical Dosing, Backwash & 5 µm Bag Filters'
        }
        refCode={`PAVIA · ${fromDate} to ${toDate}`}
        printedTs={printedTs}
      />

      <div style={REPORT_META_BOX_STYLE}>
        <div>
          <strong>Intake Raw:</strong> {fmt(totals.intakeRawM3, 1)} m³
        </div>
        <div>
          <strong>Pre-MMF:</strong> {fmt(totals.preMmfM3, 1)} m³
        </div>
        <div>
          <strong>Distribution:</strong> {fmt(totals.distributionM3, 1)} m³
        </div>
        <div>
          <strong>Free Water:</strong> {fmt(totals.freeWaterM3, 1)} m³
        </div>
        <div>
          <strong>Backwash:</strong> {fmt(totals.backwashM3, 1)} m³ ({totals.backwashRuns}×)
        </div>
        <div>
          <strong>Recovery:</strong> {totals.recoveryPct !== null ? `${totals.recoveryPct.toFixed(1)}%` : '—'}
        </div>
        <div>
          <strong>Power:</strong> {fmt(totals.powerKwh, 1)} kWh
        </div>
        <div>
          <strong>Bag Filters (5 µm):</strong> {totals.newBagFilters} New / {totals.washedBagFilters} Washed
        </div>
        <div>
          <strong>Compliance:</strong> {compliance.loggedDays}/{compliance.expectedDays} days logged
        </div>
        {canManageCosts && (
          <>
            <div>
              <strong>Prod. Cost (Chem+Power):</strong> {formatPhp(totals.productionCostPhp)}
            </div>
            <div>
              <strong>New Bag Filters:</strong> {formatPhp(totals.newBagFilterCostPhp)}
            </div>
            <div>
              <strong>Unit Cost (Dist / Total):</strong>{' '}
              {totals.costPerDistM3 !== null ? `${formatPhp(totals.costPerDistM3)} / m³` : '—'} /{' '}
              {totals.costPerDeliveredM3 !== null ? `${formatPhp(totals.costPerDeliveredM3)} / m³` : '—'}
            </div>
          </>
        )}
      </div>

      <div>
        <div style={REPORT_SECTION_BAR_STYLE}>DAILY BREAKDOWN</div>
        <table style={REPORT_TABLE_STYLE}>
          <thead>
            <tr>
              <th style={REPORT_TH_STYLE}>Date</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Power (kWh)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Intake (m³)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Pre-MMF (m³)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Dist (m³)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Free (m³)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>BW (m³)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>PAC (kg)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Poly (kg)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Cl₂ (kg/L)</th>
              <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Bags N/W</th>
              {canManageCosts && (
                <>
                  <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Chem ₱</th>
                  <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Power ₱</th>
                  <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>Prod ₱</th>
                  <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>New Bags ₱</th>
                  <th style={{ ...REPORT_TH_STYLE, textAlign: 'right' }}>₱/m³ (Dist)</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {activeDays.map((d) => (
              <tr key={d.date}>
                <td style={REPORT_TD_STYLE}>{d.date}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{fmt(d.powerKwh, 1)}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{fmt(d.intakeRawM3, 1)}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{fmt(d.preMmfM3, 1)}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{fmt(d.distributionM3, 1)}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{fmt(d.freeWaterM3, 1)}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{fmt(d.backwashM3, 1)}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{fmt(d.pacKg, 1)}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{fmt(d.polymerKg, 1)}</td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>
                  {d.chlorineGranKg > 0 || d.chlorineLiqL > 0
                    ? `${fmt(d.chlorineGranKg, 1)}/${fmt(d.chlorineLiqL, 1)}`
                    : '0'}
                </td>
                <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>
                  {d.newBagFilters}/{d.washedBagFilters}
                </td>
                {canManageCosts && (
                  <>
                    <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{formatPhp(d.totalChemCostPhp)}</td>
                    <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{formatPhp(d.powerCostPhp)}</td>
                    <td style={{ ...REPORT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                      {formatPhp(d.productionCostPhp)}
                    </td>
                    <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{formatPhp(d.newBagFilterCostPhp)}</td>
                    <td style={{ ...REPORT_TD_STYLE, textAlign: 'right' }}>{formatPhp(d.costPerDistM3)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ReportSignatureGrid
        entries={[
          { topLabel: 'Prepared by:', roleTitle: 'Plant Operator / Lead' },
          { topLabel: 'Checked by:', roleTitle: 'Department Head' },
          { topLabel: 'Noted by:', roleTitle: 'Operations Manager / Admin' },
        ]}
      />
    </PrintableDocumentShell>
  );
}
