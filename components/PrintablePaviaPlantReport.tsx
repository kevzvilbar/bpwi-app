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
  PrintSectionHeader,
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
      stacked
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

      <div className="paper-meta paper-tabular">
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
        <table className="paper-table">
          <thead>
            <tr>
              <th>Date</th>
              <th className="paper-number">{lblPower} (kWh)</th>
              <th className="paper-number">{lblIntake} (m³)</th>
              <th className="paper-number">{lblPreMmf} (m³)</th>
              {showBelcy && <th className="paper-number">{lblBelcy} (m³)</th>}
              <th className="paper-number">{lblDist} (m³)</th>
              <th className="paper-number">{lblFree} (m³)</th>
              {activeCustomMeters.map((cm) => (
                <th key={cm.key} className="paper-number">
                  {cm.name} ({cm.unit})
                </th>
              ))}
              <th className="paper-number">BW (m³)</th>
              <th className="paper-number">PAC (kg)</th>
              <th className="paper-number">Poly (kg)</th>
              <th className="paper-number">Cl₂ (kg/L)</th>
              <th className="paper-number">DPD (pcs)</th>
              <th className="paper-number">Bags N/W</th>
              {canManageCosts && (
                <>
                  <th className="paper-number">Chem ₱</th>
                  <th className="paper-number">Power ₱</th>
                  {totals.gensetDieselCostPhp > 0 && (
                    <th className="paper-number">Diesel ₱</th>
                  )}
                  <th className="paper-number">Bag Filt ₱</th>
                  <th className="paper-number">Prod ₱</th>
                  <th className="paper-number">₱/m³ (Dist)</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {activeDays.map((d) => (
              <tr key={d.date}>
                <td className="paper-date" title={d.date}>
                  {formatShortDayDate(d.date)}
                </td>
                <td className="paper-number">{fmt(d.powerKwh, 1)}</td>
                <td className="paper-number">{fmt(d.intakeRawM3, 1)}</td>
                <td className="paper-number">{fmt(d.preMmfM3, 1)}</td>
                {showBelcy && <td className="paper-number">{fmt(d.belcyCommercialM3, 1)}</td>}
                <td className="paper-number">{fmt(d.distributionM3, 1)}</td>
                <td className="paper-number">{fmt(d.freeWaterM3, 1)}</td>
                {activeCustomMeters.map((cm) => (
                  <td key={cm.key} className="paper-number">
                    {fmt(d.customMeterDeltas[cm.key], 1)}
                  </td>
                ))}
                <td className="paper-number">{fmt(d.backwashM3, 1)}</td>
                <td className="paper-number">{fmt(d.pacKg, 1)}</td>
                <td className="paper-number">{fmt(d.polymerKg, 1)}</td>
                <td className="paper-number">
                  {d.chlorineGranKg > 0 || d.chlorineLiqL > 0
                    ? `${fmt(d.chlorineGranKg, 1)}/${fmt(d.chlorineLiqL, 1)}`
                    : '0'}
                </td>
                <td className="paper-number">{d.chlorineReagentPcs}</td>
                <td className="paper-number">
                  {d.newBagFilters}/{d.washedBagFilters}
                </td>
                {canManageCosts && (
                  <>
                    <td className="paper-number">{formatPhp(d.totalChemCostPhp)}</td>
                    <td className="paper-number">{formatPhp(d.powerCostPhp)}</td>
                    {totals.gensetDieselCostPhp > 0 && (
                      <td className="paper-number">{formatPhp(d.gensetDieselCostPhp)}</td>
                    )}
                    <td className="paper-number">{formatPhp(d.newBagFilterCostPhp)}</td>
                    <td className="paper-number paper-strong">
                      {formatPhp(d.productionCostPhp)}
                    </td>
                    <td className="paper-number">{formatPhp(d.costPerDistM3)}</td>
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
