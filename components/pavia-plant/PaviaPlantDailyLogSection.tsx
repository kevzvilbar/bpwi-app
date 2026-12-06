'use client';

import { formatShortDayDate } from '@/lib/date';
import {
  formatPhp,
  getActiveCustomMeters,
  resolvePaviaMeterLabel,
  type PaviaDailyReadingRow,
  type PaviaPlantConfigRow,
  type PaviaPlantSummary,
} from '@/lib/pavia-plant-ops';
import { Badge, EmptyState } from '@/components/ui';
import { formatNumber as fmtNum } from '@/lib/number-format';

type PaviaSummaryDayRow = PaviaPlantSummary['days'][number];

export interface PaviaPlantDailyLogSectionProps {
  visibleRows: PaviaSummaryDayRow[];
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  loading: boolean;
  canLogReadings: boolean;
  canManageCosts: boolean;
  verifyingId: string | null;
  onOpenReadingModal: (date: string) => void;
  onVerifyReading: (reading: PaviaDailyReadingRow) => void;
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
  return (
    <div className="card card-pad stack-sm">
      <div className="row-between-wrap">
        <div>
          <strong style={{ fontSize: 14 }}>
            Daily Operations &amp; Meter Log ({visibleRows.length} day{visibleRows.length === 1 ? '' : 's'})
          </strong>
          <div className="text-secondary-xs">
            First baseline day establishes starting meter index; daily deltas begin on day 2.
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
                    <div className="row-wrap" style={{ gap: 6 }}>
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
                    BW: {fmtNum(d.backwashM3, 1)} m³ · PAC: {fmtNum(d.pacKg, 1)} kg · Poly:{' '}
                    {fmtNum(d.polymerKg, 1)} kg · 5 µm Bags: {d.newBagFilters} new / {d.washedBagFilters} washed
                  </div>
                  {canManageCosts && (
                    <div className="text-xs font-bold tabular-nums">
                      Prod (Chem+Power+Diesel): {formatPhp(d.productionCostPhp)} · Diesel:{' '}
                      {formatPhp(d.gensetDieselCostPhp)} · New Bags: {formatPhp(d.newBagFilterCostPhp)} · ₱/m³ (Dist):{' '}
                      {formatPhp(d.costPerDistM3)}
                    </div>
                  )}
                  <div className="row-wrap" style={{ gap: 6 }}>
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
          <div className="responsive-table-wrap scroll-x">
            <table className="data-table data-table-sticky">
              <thead>
                <tr>
                  <th>Date</th>
                  <th style={{ textAlign: 'right' }}>{lblPower} (kWh)</th>
                  <th style={{ textAlign: 'right' }}>Diesel (L)</th>
                  <th style={{ textAlign: 'right' }}>{lblIntake} (m³)</th>
                  <th style={{ textAlign: 'right' }}>{lblPreMmf} (m³)</th>
                  {showBelcyColumn && <th style={{ textAlign: 'right' }}>{lblBelcy} (m³)</th>}
                  <th style={{ textAlign: 'right' }}>{lblDist} (m³)</th>
                  <th style={{ textAlign: 'right' }}>{lblFree} (m³)</th>
                  {activeCustomMeters.map((cm) => (
                    <th key={cm.key} style={{ textAlign: 'right' }}>
                      {cm.name} ({cm.unit})
                    </th>
                  ))}
                  <th style={{ textAlign: 'right' }}>BW (m³)</th>
                  <th style={{ textAlign: 'right' }}>PAC / Poly (kg)</th>
                  <th style={{ textAlign: 'right' }}>Cl₂ (kg/L)</th>
                  <th style={{ textAlign: 'right' }}>Bags (N/W)</th>
                  {canManageCosts && (
                    <>
                      <th style={{ textAlign: 'right' }}>Chem ₱</th>
                      <th style={{ textAlign: 'right' }}>Power ₱</th>
                      <th style={{ textAlign: 'right' }}>Diesel ₱</th>
                      <th style={{ textAlign: 'right' }}>Prod ₱</th>
                      <th style={{ textAlign: 'right' }}>New Bags ₱</th>
                      <th style={{ textAlign: 'right' }}>₱/m³ (Dist / Total)</th>
                    </>
                  )}
                  <th style={{ textAlign: 'right' }}>Status / Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((d) => {
                  const canEditRow =
                    Boolean(d.reading) &&
                    (canManageCosts || (canLogReadings && !d.reading?.verified_by));
                  const photoCount = d.reading?.meter_photo_urls?.length ?? 0;
                  return (
                    <tr key={d.date}>
                      <td className="tabular-nums" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {d.date}
                        {!d.reading && <div className="text-secondary-xs">Baseline/No reading</div>}
                      </td>
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.powerKwh, 1)}</td>
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.gensetDieselL, 1)}</td>
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.intakeRawM3, 1)}</td>
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.preMmfM3, 1)}</td>
                      {showBelcyColumn && (
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.belcyCommercialM3, 1)}</td>
                      )}
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.distributionM3, 1)}</td>
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.freeWaterM3, 1)}</td>
                      {activeCustomMeters.map((cm) => (
                        <td key={cm.key} className="tabular-nums" style={{ textAlign: 'right' }}>
                          {fmtNum(d.customMeterDeltas[cm.key], 1)}
                        </td>
                      ))}
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>{fmtNum(d.backwashM3, 1)}</td>
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>
                        {fmtNum(d.pacKg, 1)} / {fmtNum(d.polymerKg, 1)}
                      </td>
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>
                        {d.chlorineGranKg > 0 || d.chlorineLiqL > 0
                          ? `${fmtNum(d.chlorineGranKg, 1)}/${fmtNum(d.chlorineLiqL, 1)}`
                          : '0'}
                      </td>
                      <td className="tabular-nums" style={{ textAlign: 'right' }}>
                        {d.newBagFilters} / {d.washedBagFilters}
                      </td>
                      {canManageCosts && (
                        <>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatPhp(d.totalChemCostPhp)}</td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatPhp(d.powerCostPhp)}</td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatPhp(d.gensetDieselCostPhp)}</td>
                          <td className="tabular-nums" style={{ textAlign: 'right', fontWeight: 700 }}>
                            {formatPhp(d.productionCostPhp)}
                          </td>
                          <td className="tabular-nums" style={{ textAlign: 'right' }}>{formatPhp(d.newBagFilterCostPhp)}</td>
                          <td className="tabular-nums" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {formatPhp(d.costPerDistM3)} / {formatPhp(d.costPerDeliveredM3)}
                          </td>
                        </>
                      )}
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="row-wrap" style={{ justifyContent: 'flex-end', gap: 6 }}>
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
                            canLogReadings && (
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => onOpenReadingModal(d.date)}
                              >
                                Log
                              </button>
                            )
                          )}
                          {canEditRow && (
                            <button type="button" className="btn btn-sm" onClick={() => onOpenReadingModal(d.date)}>
                              Edit
                            </button>
                          )}
                          {canManageCosts && d.reading && !d.reading.verified_by && (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={verifyingId === d.reading.id}
                              onClick={() => onVerifyReading(d.reading!)}
                            >
                              {verifyingId === d.reading.id ? '…' : 'Verify'}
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
        </>
      )}
    </div>
  );
}
