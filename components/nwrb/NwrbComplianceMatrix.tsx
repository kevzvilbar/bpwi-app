'use client';

import { Fragment } from 'react';
import {
  formatNwrbNumber,
  type NwrbPeriodKey,
  type NwrbPermitteeProfile,
  type NwrbQuarterlySubmissionRow,
  type NwrbSourceRow,
  type NwrbSubmissionStatus,
  type NwrbTwelveMonthRow,
} from '@/lib/nwrb-extraction';
import {
  resolveSourcePermittee,
  type NwrbExtraPermitteeProfile,
} from '@/lib/nwrb-profiles';
import { Badge, EmptyState } from '@/components/ui';

export interface NwrbComplianceSourceSummary {
  source: NwrbSourceRow;
  monthRows: NwrbTwelveMonthRow[];
  periodRows: NwrbTwelveMonthRow[];
  totalM3: number;
  filledCount: number;
  expectedCount: number;
  grantedMaxM3: number | null;
  utilPct: number | null;
  submission: NwrbQuarterlySubmissionRow | null;
}

export interface NwrbComplianceMatrixProps {
  rowsBySource: readonly NwrbComplianceSourceSummary[];
  periodKey: NwrbPeriodKey;
  includedMonths: readonly number[];
  permittee: NwrbPermitteeProfile;
  profiles: readonly NwrbExtraPermitteeProfile[];
  profileLabelBySourceId: ReadonlyMap<string, string>;
  showProfileHeaders: boolean;
  canManage: boolean;
  canLogReadings: boolean;
  schemaMissing: boolean;
  busy: boolean;
  onSeedSources: () => void;
  onOpenPrint: (sourceId: string) => void;
  onOpenBatch: (sourceId: string) => void;
  onOpenSetup: (sourceId: string) => void;
  onSyncPavia: (source: NwrbSourceRow) => void;
  onUpdateStatus: (source: NwrbSourceRow, nextStatus: NwrbSubmissionStatus) => void;
}

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export default function NwrbComplianceMatrix({
  rowsBySource,
  periodKey,
  includedMonths,
  permittee,
  profiles,
  profileLabelBySourceId,
  showProfileHeaders,
  canManage,
  canLogReadings,
  schemaMissing,
  busy,
  onSeedSources,
  onOpenPrint,
  onOpenBatch,
  onOpenSetup,
  onSyncPavia,
  onUpdateStatus,
}: NwrbComplianceMatrixProps) {
  if (rowsBySource.length === 0) {
    return (
      <div className="card card-pad">
        <EmptyState
          title="No NWRB wells or plant sources configured yet"
          description="Sync active wells and treatment plants from Sites & Wells to start tracking NWRB quarterly extraction."
          action={
            canManage && !schemaMissing ? (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={onSeedSources}>
                ↻ Import Active Wells &amp; Plants
              </button>
            ) : undefined
          }
        />
      </div>
    );
  }

  return (
    <>
      <div className="card card-pad-sm stack-sm nwrb-desktop-table">
        <div className="responsive-table-wrap">
          <table className="ui-datatable" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th>Source &amp; Permit</th>
                {periodKey !== 'YTD' && periodKey !== 'CUSTOM' ? (
                  includedMonths.map((m) => (
                    <th key={m} style={{ textAlign: 'right' }}>
                      {MONTH_SHORT_NAMES[m - 1]} (m³)
                    </th>
                  ))
                ) : (
                  <th style={{ textAlign: 'right' }}>Months Logged</th>
                )}
                <th style={{ textAlign: 'right' }}>Period Total (m³)</th>
                <th style={{ textAlign: 'right' }}>Granted Limit</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rowsBySource.map(({ source, periodRows, totalM3, filledCount, expectedCount, grantedMaxM3, utilPct, submission }, rowIdx) => {
                const groupLabel = profileLabelBySourceId.get(source.id) ?? '';
                const prevSource = rowIdx > 0 ? rowsBySource[rowIdx - 1].source : null;
                const startsGroup =
                  showProfileHeaders &&
                  (!prevSource || profileLabelBySourceId.get(prevSource.id) !== groupLabel);
                const matrixColSpan = 1 + (periodKey !== 'YTD' && periodKey !== 'CUSTOM' ? includedMonths.length : 1) + 4;
                const statusTone =
                  submission?.status === 'submitted'
                    ? 'ok'
                    : submission?.status === 'prepared'
                      ? 'info'
                      : 'neutral';
                const statusLabel =
                  submission?.status === 'submitted'
                    ? 'Submitted'
                    : submission?.status === 'prepared'
                      ? 'Prepared'
                      : 'Draft';

                return (
                  <Fragment key={source.id}>
                    {startsGroup && (
                      <tr className="nwrb-profile-group-row">
                        <td colSpan={matrixColSpan}>
                          <strong>{groupLabel}</strong>
                          <span className="text-secondary-xs">
                            {' '}· {resolveSourcePermittee(source, permittee, profiles).permittee_name || 'Permittee not set'}
                          </span>
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td>
                        <div className="font-bold">{source.source_name}</div>
                        <div className="text-secondary-xs">
                          {source.source_kind === 'surfacewater' ? 'Surfacewater' : 'Groundwater'} ·{' '}
                          {source.permit_no ? `WP ${source.permit_no}` : 'Permit not set'}
                          {source.granted_lps !== null ? ` · ${source.granted_lps} lps` : ''}
                        </div>
                      </td>

                      {periodKey !== 'YTD' && periodKey !== 'CUSTOM' ? (
                        periodRows.map((mr) => (
                          <td key={mr.monthNumber} className="tabular-nums" style={{ textAlign: 'right' }}>
                            {mr.consumptionM3 !== null ? formatNwrbNumber(mr.consumptionM3, 2) : '—'}
                          </td>
                        ))
                      ) : (
                        <td className="tabular-nums" style={{ textAlign: 'right' }}>
                          {filledCount} / {expectedCount}
                        </td>
                      )}

                      <td className="tabular-nums font-bold" style={{ textAlign: 'right' }}>
                        {formatNwrbNumber(totalM3, 2) || '0.00'}
                      </td>

                      <td className="tabular-nums" style={{ textAlign: 'right' }}>
                        {grantedMaxM3 !== null ? (
                          <div>
                            <Badge tone={utilPct !== null && utilPct > 100 ? 'danger' : 'ok'} size="sm">
                              {utilPct}% of {formatNwrbNumber(grantedMaxM3, 0)} m³
                            </Badge>
                          </div>
                        ) : (
                          <span className="text-muted-xs">Set LPS</span>
                        )}
                      </td>

                      <td>
                        <Badge tone={statusTone} size="sm">{statusLabel}</Badge>
                      </td>

                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div className="row-xs" style={{ gap: 4, justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-xs btn-primary"
                            onClick={() => onOpenPrint(source.id)}
                          >
                            Form / Print
                          </button>
                          {canLogReadings && (
                            <button
                              type="button"
                              className="btn btn-xs"
                              onClick={() => onOpenBatch(source.id)}
                            >
                              Readings
                            </button>
                          )}
                          {source.pavia_meter_column && canLogReadings && (
                            <button
                              type="button"
                              className="btn btn-xs"
                              disabled={busy}
                              onClick={() => onSyncPavia(source)}
                              title={`Pull month-end ${source.pavia_meter_column} from Pavia Daily Readings`}
                            >
                              Sync Pavia
                            </button>
                          )}
                          {canManage && (
                            <>
                              {submission?.status !== 'submitted' ? (
                                <button
                                  type="button"
                                  className="btn btn-xs"
                                  disabled={busy}
                                  onClick={() =>
                                    onUpdateStatus(
                                      source,
                                      submission?.status === 'prepared' ? 'submitted' : 'prepared',
                                    )
                                  }
                                >
                                  {submission?.status === 'prepared' ? 'Mark Submitted' : 'Mark Prepared'}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="btn btn-xs"
                                onClick={() => onOpenSetup(source.id)}
                              >
                                Config
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="nwrb-mobile-cards" aria-label="NWRB sources mobile list">
        {rowsBySource.map(({ source, periodRows, totalM3, filledCount, expectedCount, grantedMaxM3, utilPct, submission }, rowIdx) => {
          const groupLabel = profileLabelBySourceId.get(source.id) ?? '';
          const prevSource = rowIdx > 0 ? rowsBySource[rowIdx - 1].source : null;
          const startsGroup =
            showProfileHeaders &&
            (!prevSource || profileLabelBySourceId.get(prevSource.id) !== groupLabel);
          const statusTone =
            submission?.status === 'submitted'
              ? 'ok'
              : submission?.status === 'prepared'
                ? 'info'
                : 'neutral';
          const statusLabel =
            submission?.status === 'submitted'
              ? 'Submitted'
              : submission?.status === 'prepared'
                ? 'Prepared'
                : 'Draft';

          return (
            <Fragment key={source.id}>
              {startsGroup && (
                <div className="nwrb-mobile-group-hdr">
                  <strong>{groupLabel}</strong>
                  <span className="text-secondary-xs">
                    {' '}· {resolveSourcePermittee(source, permittee, profiles).permittee_name || 'Permittee not set'}
                  </span>
                </div>
              )}
              <div className="card nwrb-source-card">
                <div className="row-between-wrap" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                    <div className="font-bold" style={{ fontSize: 15 }}>{source.source_name}</div>
                    <div className="text-secondary-xs">
                      {source.source_kind === 'surfacewater' ? 'Surfacewater' : 'Groundwater'} ·{' '}
                      {source.permit_no ? `WP ${source.permit_no}` : 'Permit not set'}
                      {source.granted_lps !== null ? ` · ${source.granted_lps} lps` : ''}
                    </div>
                  </div>
                  <Badge tone={statusTone} size="sm">{statusLabel}</Badge>
                </div>

                {periodKey !== 'YTD' && periodKey !== 'CUSTOM' ? (
                  <div className="nwrb-month-mini-grid">
                    {periodRows.map((mr) => (
                      <div key={mr.monthNumber} className="nwrb-month-mini-cell">
                        <span className="text-muted-xs" style={{ fontWeight: 700 }}>
                          {MONTH_SHORT_NAMES[mr.monthNumber - 1]}
                        </span>
                        <span className="tabular-nums font-bold" style={{ fontSize: 13 }}>
                          {mr.consumptionM3 !== null ? `${formatNwrbNumber(mr.consumptionM3, 2)} m³` : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-secondary-xs">
                    Months logged: <strong className="tabular-nums">{filledCount} / {expectedCount}</strong>
                  </div>
                )}

                <div className="nwrb-source-totals-row">
                  <div>
                    <span className="text-secondary-xs">Period Total </span>
                    <strong className="tabular-nums" style={{ fontSize: 14 }}>
                      {formatNwrbNumber(totalM3, 2) || '0.00'} m³
                    </strong>
                  </div>
                  {grantedMaxM3 !== null ? (
                    <Badge tone={utilPct !== null && utilPct > 100 ? 'danger' : 'ok'} size="sm">
                      {utilPct}% of {formatNwrbNumber(grantedMaxM3, 0)} m³
                    </Badge>
                  ) : (
                    <span className="text-muted-xs">Set granted LPS</span>
                  )}
                </div>

                <div className="nwrb-source-card-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary pavia-log-cta-btn"
                    onClick={() => onOpenPrint(source.id)}
                  >
                    Form / Print
                  </button>
                  {canLogReadings && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onOpenBatch(source.id)}
                    >
                      Readings
                    </button>
                  )}
                  {source.pavia_meter_column && canLogReadings && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() => onSyncPavia(source)}
                    >
                      Sync Pavia
                    </button>
                  )}
                  {canManage && submission?.status !== 'submitted' && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() =>
                        onUpdateStatus(
                          source,
                          submission?.status === 'prepared' ? 'submitted' : 'prepared',
                        )
                      }
                    >
                      {submission?.status === 'prepared' ? 'Submitted' : 'Prepared'}
                    </button>
                  )}
                  {canManage && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onOpenSetup(source.id)}
                    >
                      Config
                    </button>
                  )}
                </div>
              </div>
            </Fragment>
          );
        })}
      </div>
    </>
  );
}
