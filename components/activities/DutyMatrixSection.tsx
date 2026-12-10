'use client';

import { fmtTimeManila, formatShortDayDate } from '@/lib/date';
import { DEFAULT_STATION_CODE, formatShiftCode } from '@/lib/roster-helpers';
import { Badge } from '@/components/ui';

export interface DutyMatrixRow {
  op: { id: string; full_name: string };
  shift?: { code: string } | null;
  area?: { code: string } | null;
  standbyType?: string;
  isOnDuty: boolean;
  logsCount: number;
  pmsClosedToday: number;
  lastTimestamp: string | null;
}

export interface DutyMatrixSectionProps {
  date: string;
  dutyMatrix: DutyMatrixRow[];
  visibleDutyRows: DutyMatrixRow[];
  idleOnDutyCount: number;
  matrixPreviewCount: number;
  matrixExpanded: boolean;
  filterOpId: string;
  isAdmin: boolean;
  canLogActivity: boolean;
  currentOperatorId: string | null;
  onToggleFilterOp: (opId: string) => void;
  onOpenNewLogger: (opId: string) => void;
  onToggleExpanded: () => void;
}

/** Reconciles the scheduled duty roster against logged activities and closed PM tasks for a given date. */
export default function DutyMatrixSection({
  date,
  dutyMatrix,
  idleOnDutyCount,
  matrixExpanded,
  filterOpId,
  isAdmin,
  canLogActivity,
  currentOperatorId,
  onToggleFilterOp,
  onOpenNewLogger,
  onToggleExpanded,
}: DutyMatrixSectionProps) {
  const onDutyCount = dutyMatrix.filter((r) => r.isOnDuty).length;
  const extraActiveCount = dutyMatrix.length - onDutyCount;
  const activeFilterName = filterOpId
    ? dutyMatrix.find((r) => r.op.id === filterOpId)?.op.full_name ?? null
    : null;

  return (
    <div className={`card stack-sm duty-strip-card${matrixExpanded ? ' is-expanded' : ''}`} style={{ padding: matrixExpanded ? 14 : '8px 12px' }}>
      <div className="duty-strip" style={{ padding: 0 }}>
        <div className="duty-strip-mobile-summary">
          <span className="duty-strip-mobile-title">Crew</span>
          <span className="duty-strip-mobile-meta tabular-nums">
            {onDutyCount} on duty
            {extraActiveCount > 0 ? ` · +${extraActiveCount} standby` : ''}
            {idleOnDutyCount > 0 ? ` · ${idleOnDutyCount} idle` : ''}
            {activeFilterName ? ` · ${activeFilterName}` : ''}
          </span>
        </div>

        <div className="duty-strip-summary">
          <strong className="section-eyebrow" style={{ marginRight: 2 }}>
            Crew ({formatShortDayDate(date)})
          </strong>
          <Badge size="sm" tone="ok">{onDutyCount} on duty</Badge>
          {extraActiveCount > 0 && (
            <Badge size="sm" tone="info">+{extraActiveCount} standby</Badge>
          )}
          {idleOnDutyCount > 0 && (
            <Badge size="sm" tone="warn">{idleOnDutyCount} idle</Badge>
          )}
        </div>

        <div className="duty-strip-chips" role="group" aria-label="Filter logs by crew member">
          {dutyMatrix.length === 0 ? (
            <span className="text-secondary-xs">No crew scheduled</span>
          ) : (
            dutyMatrix.map((row) => {
              const hasOutput = row.logsCount > 0 || row.pmsClosedToday > 0;
              const isFiltered = filterOpId === row.op.id;
              const totalCount = row.logsCount + row.pmsClosedToday;
              return (
                <button
                  key={row.op.id}
                  type="button"
                  aria-pressed={isFiltered}
                  className={`duty-chip${isFiltered ? ' is-active' : ''}`}
                  onClick={() => onToggleFilterOp(isFiltered ? '' : row.op.id)}
                  title={`${row.op.full_name} · ${row.shift ? formatShiftCode(row.shift.code) : 'Unscheduled'} (${row.logsCount} logs${row.pmsClosedToday ? `, ${row.pmsClosedToday} PM` : ''})`}
                >
                  <span
                    className="duty-chip-dot"
                    aria-hidden="true"
                    style={{ background: hasOutput ? 'var(--dot-ok)' : 'var(--dot-warn)' }}
                  />
                  <span>{row.op.full_name}</span>
                  <span className="tabular-nums text-secondary-xs">{totalCount}</span>
                </button>
              );
            })
          )}
        </div>

        {dutyMatrix.length > 0 && (
          <button
            type="button"
            className="btn btn-xs"
            style={{ flexShrink: 0 }}
            aria-expanded={matrixExpanded}
            onClick={onToggleExpanded}
          >
            {matrixExpanded ? 'Collapse' : 'Matrix'}
          </button>
        )}
      </div>

      {matrixExpanded && dutyMatrix.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(245px, 1fr))', gap: 8, paddingTop: 4, borderTop: '1px solid var(--border-light)' }}>
          {dutyMatrix.map((row) => {
            const hasOutput = row.logsCount > 0 || row.pmsClosedToday > 0;
            const canLogForThisOp = isAdmin || (canLogActivity && currentOperatorId === row.op.id);
            const isFiltered = filterOpId === row.op.id;
            return (
              <div
                key={row.op.id}
                className="card stack-xs"
                style={{
                  padding: '8px 10px',
                  background: isFiltered ? 'var(--surface-hover)' : 'var(--surface)',
                  borderColor: isFiltered ? 'var(--accent)' : 'var(--border-light)',
                }}
              >
                <div className="row-between" style={{ alignItems: 'start' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="font-bold" style={{ fontSize: 13 }}>{row.op.full_name}</div>
                    <div className="text-secondary-xs">
                      {row.shift ? formatShiftCode(row.shift.code) : 'Unscheduled'} ·{' '}
                      {row.area ? row.area.code : row.isOnDuty ? DEFAULT_STATION_CODE : '—'}
                      {row.standbyType && (
                        <span className="font-bold" style={{ marginLeft: 5, color: 'var(--violet)' }}>
                          · {row.standbyType}
                        </span>
                      )}
                    </div>
                  </div>
                  <Badge size="sm" tone={hasOutput ? 'ok' : 'warn'}>
                    {hasOutput
                      ? `${row.logsCount} log${row.logsCount === 1 ? '' : 's'}${row.pmsClosedToday ? ` + ${row.pmsClosedToday} PM` : ''}`
                      : '0 logs'}
                  </Badge>
                </div>
                <div className="row-between text-secondary-xs" style={{ gap: 6 }}>
                  <span style={{ whiteSpace: 'nowrap' }}>Last: {row.lastTimestamp ? fmtTimeManila(row.lastTimestamp) : '—'}</span>
                  <div className="row-xs" style={{ flexWrap: 'nowrap', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-xs"
                      style={{ whiteSpace: 'nowrap' }}
                      onClick={() => onToggleFilterOp(isFiltered ? '' : row.op.id)}
                    >
                      {isFiltered ? 'Clear' : 'Filter Feed'}
                    </button>
                    {canLogForThisOp && (
                      <button
                        type="button"
                        className="btn btn-xs"
                        style={{ whiteSpace: 'nowrap' }}
                        onClick={() => onOpenNewLogger(row.op.id)}
                      >
                        + Log
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
