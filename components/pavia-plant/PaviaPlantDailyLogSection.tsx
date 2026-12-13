'use client';

import { useState } from 'react';
import { formatShortDayDate } from '@/lib/date';
import {
  formatPhp,
  getActiveCustomMeters,
  resolvePaviaMeterLabel,
  type PaviaDailyReadingRow,
  type PaviaMeterFlag,
  type PaviaPlantConfigRow,
  type PaviaPlantSummary,
} from '@/lib/pavia-plant-ops';
import {
  getActiveRemarksForDate,
  getOpenRemarksByMeter,
  isRepairableRemarkStatus,
  PAVIA_METER_REMARK_STATUS_LABELS,
  resolvePaviaMeterShortLabel,
  type PaviaMeterRemarkRow,
} from '@/lib/pavia-meter-remarks';
import PaviaMeterRemarkStrip from '@/components/pavia-plant/PaviaMeterRemarkStrip';
import PaviaMeterStatusChips from '@/components/pavia-plant/PaviaMeterStatusChips';
import { Badge, EmptyState, SegmentedTabs } from '@/components/ui';
import { formatNumber as fmtNum } from '@/lib/number-format';

type PaviaSummaryDayRow = PaviaPlantSummary['days'][number];

type ColumnGroup = 'water' | 'quality' | 'power' | 'chem' | 'cost' | 'all';
type ValueKind = 'qty' | 'qty2' | 'count' | 'php';

interface LogColumn {
  key: string;
  group: Exclude<ColumnGroup, 'all'>;
  name: string;
  unit: string;
  kind: ValueKind;
  strong?: boolean;
  /** Meter behind the column, so cells covered by a confirmed remark can be marked. */
  meter?: string;
  /** Marks the value with an asterisk when it is calculated rather than read from an assigned meter. */
  derived?: (d: PaviaSummaryDayRow) => boolean;
  value: (d: PaviaSummaryDayRow) => number | null | undefined;
}

/**
 * One table cell value. Missing readings (null) render a dim em dash with a tint so gaps are visible;
 * a real zero renders as a dim "0" so the non-zero numbers stand out.
 */
function LogValue({
  value,
  kind,
  derived = false,
}: {
  value: number | null | undefined;
  kind: ValueKind;
  derived?: boolean;
}) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return (
      <span className="pavia-cell-missing" title="No reading">
        <span aria-hidden="true">—</span>
        <span className="sr-only">No reading</span>
      </span>
    );
  }
  const mark = derived ? (
    <sup className="pavia-derived-mark" title="Calculated: Pre-MMF less MMF backwash, not an assigned meter reading" aria-label="calculated value">
      *
    </sup>
  ) : null;
  if (kind === 'php') return <>{formatPhp(value)}{mark}</>;
  if (value === 0) return <><span className="pavia-cell-zero">0</span>{mark}</>;
  return <>{fmtNum(value, kind === 'count' ? 0 : kind === 'qty2' ? 2 : 1)}{mark}</>;
}

export interface PaviaPlantDailyLogSectionProps {
  visibleRows: PaviaSummaryDayRow[];
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  loading: boolean;
  canLogReadings: boolean;
  canManageCosts: boolean;
  verifyingId: string | null;
  onOpenReadingModal: (date: string) => void;
  onVerifyReading: (reading: PaviaDailyReadingRow) => void;
  /** Rows are dated by operating day (meters = next morning's reading - this day's reading). */
  operatingDayAlignment?: boolean;
  /** Persistent meter remarks for Pavia Plant (open remarks stay visible across later days until resolved). */
  remarks?: readonly PaviaMeterRemarkRow[];
  /** Only Heads (`manager`) and `admin` may confirm, update, or manually resolve meter remarks. */
  canConfirmRemarks?: boolean;
  /** Whether the current user can open the Plant Meter Repair activity logger from a Stuck/Damaged remark. */
  canLogRepair?: boolean;
  onConfirmFlag?: (flag: PaviaMeterFlag, date: string) => void;
  onInspectRemark?: (remark: PaviaMeterRemarkRow) => void;
  onLogMeterRepair?: (meterKey: string) => void;
  /** The page renders the open-remark strip itself (pinned under the header), so the log must not repeat it. */
  hideRemarkStrip?: boolean;
}

/** Daily Pavia Plant operations and meter ledger (responsive mobile cards + desktop sticky table). */
export default function PaviaPlantDailyLogSection({
  visibleRows,
  plantConfig = null,
  loading,
  canLogReadings,
  canManageCosts,
  verifyingId,
  onOpenReadingModal,
  onVerifyReading,
  operatingDayAlignment = false,
  remarks = [],
  canConfirmRemarks = false,
  canLogRepair = false,
  onConfirmFlag,
  onInspectRemark,
  onLogMeterRepair,
  hideRemarkStrip = false,
}: PaviaPlantDailyLogSectionProps) {
  const activeCustomMeters = getActiveCustomMeters(plantConfig);
  const lblPower = resolvePaviaMeterLabel(plantConfig, 'power_meter_kwh', { short: true });
  const lblIntake = resolvePaviaMeterLabel(plantConfig, 'intake_raw_m3', { short: true });
  const lblPreMmf = resolvePaviaMeterLabel(plantConfig, 'pre_mmf_m3', { short: true });
  const lblBelcy = resolvePaviaMeterLabel(plantConfig, 'belcy_commercial_m3', { short: true });
  const lblDist = resolvePaviaMeterLabel(plantConfig, 'distribution_m3', { short: true });
  const lblFree = resolvePaviaMeterLabel(plantConfig, 'free_water_m3', { short: true });
  const showBelcyColumn = visibleRows.some(
    (d) => d.belcyCommercialM3 !== null || d.reading?.belcy_commercial_m3 != null,
  );
  const [group, setGroup] = useState<ColumnGroup>('water');
  const columns: LogColumn[] = [
    { key: 'intake', meter: 'intake_raw_m3', group: 'water', name: lblIntake, unit: 'm³', kind: 'qty', value: (d) => d.intakeRawM3 },
    { key: 'premmf', meter: 'pre_mmf_m3', group: 'water', name: lblPreMmf, unit: 'm³', kind: 'qty', value: (d) => d.preMmfM3 },
    ...(showBelcyColumn
      ? [{ key: 'belcy', meter: 'belcy_commercial_m3', group: 'water' as const, name: lblBelcy, unit: 'm³', kind: 'qty' as const, value: (d: PaviaSummaryDayRow) => d.belcyCommercialM3 }]
      : []),
    { key: 'dist', meter: 'distribution_m3', group: 'water', name: lblDist, unit: 'm³', kind: 'qty', strong: true, value: (d) => d.distributionM3 },
    { key: 'free', meter: 'free_water_m3', group: 'water', name: lblFree, unit: 'm³', kind: 'qty', value: (d) => d.freeWaterM3 },
    ...activeCustomMeters.map((cm) => ({
      key: `cm-${cm.key}`,
      meter: cm.key,
      group: 'water' as const,
      name: cm.name,
      unit: cm.unit,
      kind: 'qty' as const,
      value: (d: PaviaSummaryDayRow) => d.customMeterDeltas[cm.key],
    })),
    { key: 'produced', group: 'water', name: 'Produced', unit: 'm³', kind: 'qty', strong: true, derived: (d) => d.producedIsDerived, value: (d) => d.producedM3 },
    { key: 'bw', group: 'water', name: 'Backwash', unit: 'm³', kind: 'qty', value: (d) => d.backwashM3 },
    { key: 'raw-turb', group: 'quality', name: 'Raw Turb', unit: 'NTU', kind: 'qty2', value: (d) => d.rawTurbidityNtu },
    { key: 'prod-turb', group: 'quality', name: 'Prod Turb', unit: 'NTU', kind: 'qty2', strong: true, value: (d) => d.productTurbidityNtu },
    { key: 'raw-tds', group: 'quality', name: 'Raw TDS', unit: 'ppm', kind: 'count', value: (d) => d.rawTdsPpm },
    { key: 'prod-tds', group: 'quality', name: 'Prod TDS', unit: 'ppm', kind: 'count', strong: true, value: (d) => d.productTdsPpm },
    { key: 'cl-res', group: 'quality', name: 'Free Cl₂', unit: 'mg/L', kind: 'qty2', value: (d) => d.chlorineResidualMgL },
    { key: 'ph', group: 'quality', name: 'pH', unit: '', kind: 'qty2', value: (d) => d.phLevel },
    { key: 'power', meter: 'power_meter_kwh', group: 'power', name: lblPower, unit: 'kWh', kind: 'qty', strong: true, value: (d) => d.powerKwh },
    { key: 'diesel', group: 'power', name: 'Genset diesel', unit: 'L', kind: 'qty', value: (d) => d.gensetDieselL },
    { key: 'pac', group: 'chem', name: 'PAC', unit: 'kg', kind: 'qty', value: (d) => d.pacKg },
    { key: 'poly', group: 'chem', name: 'Polymer', unit: 'kg', kind: 'qty', value: (d) => d.polymerKg },
    { key: 'cl-gran', group: 'chem', name: 'Cl₂ granular', unit: 'kg', kind: 'qty', value: (d) => d.chlorineGranKg },
    { key: 'cl-liq', group: 'chem', name: 'Cl₂ liquid', unit: 'L', kind: 'qty', value: (d) => d.chlorineLiqL },
    { key: 'cl-reagent', group: 'chem', name: 'Cl₂ DPD reagents', unit: 'pcs', kind: 'count', value: (d) => d.chlorineReagentPcs },
    { key: 'bags-new', group: 'chem', name: 'Bags new', unit: 'pcs', kind: 'count', value: (d) => d.newBagFilters },
    { key: 'bags-washed', group: 'chem', name: 'Bags washed', unit: 'pcs', kind: 'count', value: (d) => d.washedBagFilters },
    { key: 'bags-restocked', group: 'chem', name: 'Bags restocked', unit: 'pcs', kind: 'count', value: (d) => d.washedReturnedBagFilters ?? 0 },
    ...(canManageCosts
      ? ([
          { key: 'c-chem', group: 'cost', name: 'Chemicals', unit: '₱', kind: 'php', value: (d) => d.totalChemCostPhp },
          { key: 'c-power', group: 'cost', name: 'Power', unit: '₱', kind: 'php', value: (d) => d.powerCostPhp },
          { key: 'c-diesel', group: 'cost', name: 'Diesel', unit: '₱', kind: 'php', value: (d) => d.gensetDieselCostPhp },
          { key: 'c-bags', group: 'cost', name: 'Bag filt', unit: '₱', kind: 'php', value: (d) => d.newBagFilterCostPhp },
          { key: 'c-prod', group: 'cost', name: 'Production', unit: '₱', kind: 'php', strong: true, value: (d) => d.productionCostPhp },
          { key: 'c-m3-dist', group: 'cost', name: 'Per m³ dist.', unit: '₱/m³', kind: 'php', value: (d) => d.costPerDistM3 },
          { key: 'c-m3-total', group: 'cost', name: 'Per m³ total', unit: '₱/m³', kind: 'php', value: (d) => d.costPerDeliveredM3 },
          { key: 'c-m3-prod', group: 'cost', name: 'Per m³ prod.', unit: '₱/m³', kind: 'php', derived: (d) => d.producedIsDerived, value: (d) => d.costPerProducedM3 },
        ] satisfies LogColumn[])
      : []),
  ];
  const openRemarksByMeter = getOpenRemarksByMeter(remarks);
  const remarkText = (r: PaviaMeterRemarkRow) =>
    `${resolvePaviaMeterShortLabel(r.meter_key, plantConfig as PaviaPlantConfigRow | null)}: ${PAVIA_METER_REMARK_STATUS_LABELS[r.status]}`;
  const derivedRows = visibleRows.filter((d) => d.producedIsDerived && d.producedM3 !== null);
  const unmeteredRows = derivedRows.filter((d) => d.backwashUnmeteredRuns > 0);
  const estimatedRows = derivedRows.filter((d) => d.backwashEstimatedRuns > 0);
  const groupItems: { id: ColumnGroup; label: string }[] = [
    { id: 'water', label: 'Water' },
    { id: 'quality', label: 'Quality' },
    { id: 'power', label: 'Power & fuel' },
    { id: 'chem', label: 'Chemicals' },
    ...(canManageCosts ? [{ id: 'cost' as const, label: 'Costs' }] : []),
    { id: 'all', label: 'All' },
  ];
  return (
    <div className="card card-pad stack-sm">
      <div className="row-between-wrap">
        <div>
          <strong className="u-font-size-14px">
            Daily Operations &amp; Meter Log ({visibleRows.length} day{visibleRows.length === 1 ? '' : 's'})
          </strong>
          <div className="text-secondary-xs">
            {operatingDayAlignment
              ? "Each row is an operating day: meters = next morning's reading − this day's reading, with this day's own backwash and chemicals. Today stays pending until tomorrow's reading."
              : 'First baseline day establishes starting meter index; daily deltas begin on day 2.'}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="text-secondary-xs">Loading Pavia Plant data…</div>
      ) : visibleRows.length === 0 ? (
        <EmptyState
          title="No Pavia Plant readings or dosing logs for this period"
          description="Click + Log Daily Meters above to record today's readings."
        />
      ) : (
        <>
          {!hideRemarkStrip && (
            <PaviaMeterRemarkStrip
              remarks={remarks}
              plantConfig={plantConfig}
              canConfirmRemarks={canConfirmRemarks}
              canLogRepair={canLogRepair}
              onInspectRemark={onInspectRemark}
              onLogMeterRepair={onLogMeterRepair}
            />
          )}

          {/* Mobile Cards */}
          <div className="responsive-cards">
            {visibleRows.map((d) => {
              const canEditRow =
                Boolean(d.reading) &&
                (canManageCosts || (canLogReadings && !d.reading?.verified_by));
              const photoCount = d.reading?.meter_photo_urls?.length ?? 0;
              return (
                <div key={`card-${d.date}`} className="field-subpanel stack-xs">
                  <div className="row-between-wrap">
                    <strong title={d.date}>{formatShortDayDate(d.date)}</strong>
                    <div className="row-wrap u-gap-6px">
                      {photoCount > 0 && (
                        <Badge tone="info" size="sm">
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                            <circle cx="12" cy="13" r="4" />
                          </svg>
                          {photoCount}
                        </Badge>
                      )}
                      {d.reading ? (
                        <Badge tone={d.reading.verified_by ? 'ok' : 'info'} size="sm">
                          {d.reading.verified_by ? 'Verified' : 'Logged'}
                        </Badge>
                      ) : (
                        <Badge tone="warn" size="sm">Meter Missing</Badge>
                      )}
                      <PaviaMeterStatusChips
                        d={d}
                        plantConfig={plantConfig}
                        remarks={remarks}
                        canConfirmRemarks={canConfirmRemarks}
                        onConfirmFlag={onConfirmFlag}
                      />
                    </div>
                  </div>
                  <div className="text-secondary-xs tabular-nums">
                    {lblPower}: <strong>{fmtNum(d.powerKwh, 1)} kWh</strong> · Genset Diesel:{' '}
                    <strong>{fmtNum(d.gensetDieselL, 1)} L</strong> · {lblIntake}:{' '}
                    <strong>{fmtNum(d.intakeRawM3, 1)} m³</strong> · {lblPreMmf}:{' '}
                    <strong>{fmtNum(d.preMmfM3, 1)} m³</strong> ·{' '}
                    {showBelcyColumn && (
                      <>
                        {lblBelcy}: <strong>{fmtNum(d.belcyCommercialM3, 1)} m³</strong> ·{' '}
                      </>
                    )}
                    {lblDist}: <strong>{fmtNum(d.distributionM3, 1)} m³</strong> · {lblFree}:{' '}
                    <strong>{fmtNum(d.freeWaterM3, 1)} m³</strong>
                    {activeCustomMeters.map((cm) => (
                      <span key={cm.key}>
                        {' '}· {cm.name}: <strong>{fmtNum(d.customMeterDeltas[cm.key], 1)} {cm.unit}</strong>
                      </span>
                    ))}
                  </div>
                  <div className="text-secondary-xs tabular-nums">
                    Produced: <strong>{fmtNum(d.producedM3, 1)} m³{d.producedIsDerived && d.producedM3 !== null ? '*' : ''}</strong> ·{' '}
                    BW: {fmtNum(d.backwashM3, 1)} m³ · PAC: {fmtNum(d.pacKg, 1)} kg · Poly:{' '}
                    {fmtNum(d.polymerKg, 1)} kg
                    {d.chlorineReagentPcs > 0 ? ` · DPD: ${d.chlorineReagentPcs} pcs` : ''} · 5 µm Bags:{' '}
                    {d.newBagFilters} new / {d.washedBagFilters} washed
                    {(d.washedReturnedBagFilters ?? 0) > 0 ? ` / +${d.washedReturnedBagFilters} restocked` : ''}
                  </div>
                  {getActiveRemarksForDate(remarks, d.date).length > 0 && (
                    <div className="text-secondary-xs">
                      ! {getActiveRemarksForDate(remarks, d.date).map(remarkText).join(' · ')}
                    </div>
                  )}
                  {canManageCosts && (
                    <div className="text-xs font-bold tabular-nums">
                      Chem: {formatPhp(d.totalChemCostPhp)} · Power: {formatPhp(d.powerCostPhp)} · Diesel:{' '}
                      {formatPhp(d.gensetDieselCostPhp)} · Bag filt: {formatPhp(d.newBagFilterCostPhp)} · Prod:{' '}
                      {formatPhp(d.productionCostPhp)} · ₱/m³ (Dist): {formatPhp(d.costPerDistM3)} · ₱/m³ (Prod
                      {d.producedIsDerived && d.producedM3 !== null ? '*' : ''}): {formatPhp(d.costPerProducedM3)}
                    </div>
                  )}
                  <div className="row-wrap u-gap-6px">
                    {canEditRow && d.reading && (
                      <button type="button" className="btn btn-sm" onClick={() => onOpenReadingModal(d.date)}>
                        Edit Meters
                      </button>
                    )}
                    {!d.reading && canLogReadings && (
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenReadingModal(d.date)}>
                        Log Meters
                      </button>
                    )}
                    {canManageCosts && d.reading && !d.reading.verified_by && (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={verifyingId === d.reading.id}
                        onClick={() => onVerifyReading(d.reading!)}
                      >
                        {verifyingId === d.reading.id ? 'Verifying…' : 'Verify'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="responsive-table-wrap pavia-log-wrap">
            <div className="row-between-wrap pavia-log-toolbar">
              <SegmentedTabs
                ariaLabel="Meter log column group"
                size="sm"
                items={groupItems}
                value={group}
                onChange={setGroup}
              />
              <span className="text-secondary-xs">Date and status stay pinned while you scroll.</span>
            </div>
            <div className="scroll-x pavia-log-scroll">
              <table className="data-table data-table-sticky pavia-log-table" data-show={group}>
                <thead>
                  <tr>
                    <th className="pavia-log-date-col">Date</th>
                    {columns.map((c) => {
                      const colRemark = c.meter ? openRemarksByMeter.get(c.meter) : undefined;
                      const colFaulty = Boolean(colRemark && isRepairableRemarkStatus(colRemark.status));
                      const colCls = colRemark ? (colFaulty ? ' pavia-col-faulty' : ' pavia-col-noted') : '';
                      const colTitle = colRemark ? `${remarkText(colRemark)} since ${formatShortDayDate(colRemark.remark_date)}` : undefined;
                      return (
                        <th key={c.key} className={`num${colCls}`} data-col-group={c.group} title={colTitle}>
                          <span className="th-name">
                            {colRemark && <span className={`pavia-col-dot${colFaulty ? ' is-faulty' : ' is-noted'}`} aria-hidden="true" />}
                            {c.name}
                          </span>
                          <span className="th-unit">{c.unit}</span>
                        </th>
                      );
                    })}
                    <th className="pavia-log-status-col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((d) => {
                    const canEditRow = Boolean(d.reading) && (canManageCosts || (canLogReadings && !d.reading?.verified_by));
                    const photoCount = d.reading?.meter_photo_urls?.length ?? 0;
                    const dayLabel = formatShortDayDate(d.date);
                    const dayRemarks = getActiveRemarksForDate(remarks, d.date);
                    return (
                      <tr key={d.date}>
                        <th scope="row" className="pavia-log-date-col" title={d.date}>
                          <time dateTime={d.date}>{dayLabel}</time>
                          {!d.reading && <div className="text-secondary-xs">Baseline / no reading</div>}
                        </th>
                        {columns.map((c) => {
                          const remark = c.meter ? dayRemarks.find((r) => r.meter_key === c.meter) : undefined;
                          const note = remark && `${remarkText(remark)} since ${formatShortDayDate(remark.remark_date)}`;
                          const cellVal = c.value(d);
                          const hasValue = cellVal !== null && cellVal !== undefined && Number.isFinite(cellVal);
                          const tone = remark && hasValue ? (isRepairableRemarkStatus(remark.status) ? ' pavia-cell-faulty' : ' pavia-cell-noted') : '';
                          const rendered = <LogValue value={cellVal} kind={c.kind} derived={c.derived?.(d) ?? false} />;
                          return (
                            <td key={c.key} className={`num tabular-nums${c.strong ? ' is-strong' : ''}${tone}`} data-col-group={c.group} title={note}>
                              {tone ? <span className="pavia-cell-remark-val">{rendered}</span> : rendered}
                              {note && <span className="sr-only">{note}</span>}
                            </td>
                          );
                        })}
                        <td className="pavia-log-status-col">
                          <div className="pavia-log-actions">
                            {photoCount > 0 && (
                              <Badge tone="info" size="sm">
                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                                  <circle cx="12" cy="13" r="4" />
                                </svg>
                                <span className="sr-only">Photos: </span>
                                {photoCount}
                              </Badge>
                            )}
                            <PaviaMeterStatusChips
                              d={d}
                              plantConfig={plantConfig}
                              remarks={remarks}
                              canConfirmRemarks={canConfirmRemarks}
                              onConfirmFlag={onConfirmFlag}
                            />
                            {d.reading ? (
                              <Badge tone={d.reading.verified_by ? 'ok' : 'info'} size="sm">
                                {d.reading.verified_by ? 'Verified' : 'Logged'}
                              </Badge>
                            ) : canLogReadings ? (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => onOpenReadingModal(d.date)}
                              >
                                Log
                              </button>
                            ) : (
                              <Badge tone="warn" size="sm">No reading</Badge>
                            )}
                            {canManageCosts && d.reading && !d.reading.verified_by && (
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={verifyingId === d.reading.id}
                                onClick={() => onVerifyReading(d.reading!)}
                              >
                                {verifyingId === d.reading.id ? '…' : 'Verify'}
                              </button>
                            )}
                            {canEditRow && (
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost pavia-log-edit"
                                aria-label={`Edit readings for ${dayLabel}`}
                                title="Edit readings"
                                onClick={() => onOpenReadingModal(d.date)}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                                </svg>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {derivedRows.length > 0 && (
              <div className="text-secondary-xs stack-xs pavia-log-footnote" role="note">
                <div>
                  * Calculated, not read from an assigned meter: Produced = Pre-MMF − MMF backwash (used when the Post-BF
                  meter has no reading or did not move). This is water produced into the product tanks, not water distributed, because
                  tank levels change in between. It is never saved to the Distribution field.
                </div>
                {unmeteredRows.length > 0 && (
                  <div>
                    Backwash with no recorded volume is counted as 0 m³, so Produced is overstated on:{' '}
                    {unmeteredRows.map((d) => formatShortDayDate(d.date)).join(', ')}.
                  </div>
                )}
                {estimatedRows.length > 0 && (
                  <div>
                    Backwash volume is an estimate (pipe/pressure, bucket test or flow rate) on:{' '}
                    {estimatedRows.map((d) => formatShortDayDate(d.date)).join(', ')}.
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
