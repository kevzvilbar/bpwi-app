'use client';

import {
  formatPhp,
  getActiveCustomMeters,
  resolvePaviaMeterLabel,
  type PaviaPlantConfigRow,
  type PaviaPlantSummary,
} from '@/lib/pavia-plant-ops';
import { formatPrintDate, formatShortDayDate } from '@/lib/date';
import { buildPrintDocumentTitle } from '@/lib/print-document';
import PrintableDocumentShell from '@/components/PrintableDocumentShell';
import {
  PRINT_META_GRID_STYLE,
  PRINT_TABLE_STYLE,
  PRINT_TD_STYLE,
  PRINT_TH_STYLE,
  PrintSectionHeader,
  ReportLetterhead,
  ReportSignatureGrid,
  formatReportPrintedTs,
} from '@/components/ReportSheetPrimitives';

const PRINT_TH_RIGHT = { ...PRINT_TH_STYLE, textAlign: 'right' as const };
const PRINT_TD_RIGHT = { ...PRINT_TD_STYLE, textAlign: 'right' as const };

export interface PrintablePaviaPlantReportProps {
  orgName: string;
  fromDate: string;
  toDate: string;
  canManageCosts: boolean;
  summary: PaviaPlantSummary;
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  preparedByName?: string;
  preparedSignatureUrl?: string | null;
  onClose: () => void;
}

export default function PrintablePaviaPlantReport({
  orgName,
  fromDate,
  toDate,
  canManageCosts,
  summary,
  plantConfig = null,
  preparedByName,
  preparedSignatureUrl = null,
  onClose,
}: PrintablePaviaPlantReportProps) {
  const printedTs = formatReportPrintedTs(new Date().toISOString());
  const { totals, compliance } = summary;
  const documentTitle = buildPrintDocumentTitle(['BPWI_Pavia_Plant_Ops', fromDate, toDate]);
  const activeCustomMeters = getActiveCustomMeters(plantConfig);
  const showBelcy = totals.belcyCommercialDaysCount > 0 || totals.belcyCommercialM3 > 0;
  const lblPower = resolvePaviaMeterLabel(plantConfig, 'power_meter_kwh', { short: true });
  const lblIntake = resolvePaviaMeterLabel(plantConfig, 'intake_raw_m3', { short: true });
  const lblPreMmf = resolvePaviaMeterLabel(plantConfig, 'pre_mmf_m3', { short: true });
  const lblBelcy = resolvePaviaMeterLabel(plantConfig, 'belcy_commercial_m3', { short: true });
  const lblDist = resolvePaviaMeterLabel(plantConfig, 'distribution_m3', { short: true });
  const lblFree = resolvePaviaMeterLabel(plantConfig, 'free_water_m3', { short: true });

  const activeDays = summary.days.filter(
    (d) =>
      d.reading !== null ||
      d.pacKg > 0 ||
      d.polymerKg > 0 ||
      d.chlorineGranKg > 0 ||
      d.chlorineLiqL > 0 ||
      d.chlorineReagentPcs > 0 ||
      d.backwashM3 > 0 ||
      d.newBagFilters > 0 ||
      d.washedBagFilters > 0 ||
      d.washedReturnedBagFilters > 0,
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
        variant="calm"
        orgName={orgName}
        eyebrow={orgName || 'BP Waterworks, Inc.'}
        title="Pavia Water Treatment Plant — Daily Operations Report"
        subtitle={
          canManageCosts
            ? 'Meters, Water Balance, Chemical Dosing, Backwash, 5 µm Bag Filters & Daily Production Cost'
            : 'Meters, Water Balance, Chemical Dosing, Backwash & 5 µm Bag Filters'
        }
        refCode="Pavia WTP Ops"
        dateLabel={`${formatPrintDate(fromDate)} – ${formatPrintDate(toDate)}`}
        printedTs={printedTs}
      />

      <div style={{ ...PRINT_META_GRID_STYLE, fontVariantNumeric: 'tabular-nums' }}>
        <div>
          <strong>{lblIntake}:</strong> {fmt(totals.intakeRawM3, 1)} m³
        </div>
        <div>
          <strong>{lblPreMmf}:</strong> {fmt(totals.preMmfM3, 1)} m³
        </div>
        {showBelcy && (
          <div>
            <strong>{lblBelcy}:</strong> {fmt(totals.belcyCommercialM3, 1)} m³
          </div>
        )}
        <div>
          <strong>{lblDist}:</strong> {fmt(totals.distributionM3, 1)} m³
        </div>
        <div>
          <strong>{lblFree}:</strong> {fmt(totals.freeWaterM3, 1)} m³
        </div>
        {activeCustomMeters.map((cm) => (
          <div key={cm.key}>
            <strong>{cm.name}:</strong> {fmt(totals.customMeterTotals[cm.key] ?? 0, 1)} {cm.unit}
          </div>
        ))}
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
          {totals.washedReturnedBagFilters > 0 ? ` / +${totals.washedReturnedBagFilters} Restocked` : ''}
        </div>
        <div>
          <strong>Cl₂ DPD Reagents:</strong> {totals.chlorineReagentPcs} pcs
        </div>
        <div>
          <strong>Compliance:</strong> {compliance.loggedDays}/{compliance.expectedDays} days logged
        </div>
        {canManageCosts && (
          <>
            <div>
              <strong>Production Cost (Chem + Energy + Bag Filt):</strong> {formatPhp(totals.productionCostPhp)}
            </div>
            <div>
              <strong>Bag Filt (5 µm New):</strong> {formatPhp(totals.newBagFilterCostPhp)}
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
        <PrintSectionHeader title="Daily Breakdown" />
        <table style={PRINT_TABLE_STYLE}>
          <thead>
            <tr>
              <th style={PRINT_TH_STYLE}>Date</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>{lblPower} (kWh)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>{lblIntake} (m³)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>{lblPreMmf} (m³)</th>
              {showBelcy && <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>{lblBelcy} (m³)</th>}
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>{lblDist} (m³)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>{lblFree} (m³)</th>
              {activeCustomMeters.map((cm) => (
                <th key={cm.key} style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>
                  {cm.name} ({cm.unit})
                </th>
              ))}
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>BW (m³)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>PAC (kg)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Poly (kg)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Cl₂ (kg/L)</th>
              <th style={PRINT_TH_RIGHT}>DPD (pcs)</th>
              <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Bags N/W</th>
              {canManageCosts && (
                <>
                  <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Chem ₱</th>
                  <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Power ₱</th>
                  {totals.gensetDieselCostPhp > 0 && (
                    <th style={PRINT_TH_RIGHT}>Diesel ₱</th>
                  )}
                  <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Bag Filt ₱</th>
                  <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>Prod ₱</th>
                  <th style={{ ...PRINT_TH_STYLE, textAlign: 'right' }}>₱/m³ (Dist)</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {activeDays.map((d) => (
              <tr key={d.date}>
                <td style={{ ...PRINT_TD_STYLE, whiteSpace: 'nowrap' }} title={d.date}>
                  {formatShortDayDate(d.date)}
                </td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.powerKwh, 1)}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.intakeRawM3, 1)}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.preMmfM3, 1)}</td>
                {showBelcy && <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.belcyCommercialM3, 1)}</td>}
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.distributionM3, 1)}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.freeWaterM3, 1)}</td>
                {activeCustomMeters.map((cm) => (
                  <td key={cm.key} style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                    {fmt(d.customMeterDeltas[cm.key], 1)}
                  </td>
                ))}
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.backwashM3, 1)}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.pacKg, 1)}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{fmt(d.polymerKg, 1)}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                  {d.chlorineGranKg > 0 || d.chlorineLiqL > 0
                    ? `${fmt(d.chlorineGranKg, 1)}/${fmt(d.chlorineLiqL, 1)}`
                    : '0'}
                </td>
                <td style={PRINT_TD_RIGHT}>{d.chlorineReagentPcs}</td>
                <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>
                  {d.newBagFilters}/{d.washedBagFilters}
                </td>
                {canManageCosts && (
                  <>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{formatPhp(d.totalChemCostPhp)}</td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{formatPhp(d.powerCostPhp)}</td>
                    {totals.gensetDieselCostPhp > 0 && (
                      <td style={PRINT_TD_RIGHT}>{formatPhp(d.gensetDieselCostPhp)}</td>
                    )}
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{formatPhp(d.newBagFilterCostPhp)}</td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right', fontWeight: 700 }}>
                      {formatPhp(d.productionCostPhp)}
                    </td>
                    <td style={{ ...PRINT_TD_STYLE, textAlign: 'right' }}>{formatPhp(d.costPerDistM3)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ReportSignatureGrid
        variant="calm"
        entries={[
          {
            topLabel: 'Prepared by:',
            printedName: preparedByName,
            signatureUrl: preparedSignatureUrl,
            signatureAlt: preparedByName ? `${preparedByName} signature` : 'Prepared by signature',
            roleTitle: 'Plant Operator / Lead',
          },
          { topLabel: 'Checked by:', roleTitle: 'Department Head' },
          { topLabel: 'Noted by:', roleTitle: 'Operations Manager / Admin' },
        ]}
      />
    </PrintableDocumentShell>
  );
}
