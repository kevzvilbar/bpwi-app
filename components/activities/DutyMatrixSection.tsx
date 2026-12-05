'use client';

import { fmtTimeManila } from '@/lib/date';
import { DEFAULT_STATION_CODE } from '@/lib/roster-helpers';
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
  visibleDutyRows,
  idleOnDutyCount,
  matrixPreviewCount,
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

  return (
    <div className="card card-pad stack-sm">
      <div className="row-between-wrap">
        <div>
          <strong style={{ fontSize: 14.5 }}>Daily Operator Activity Matrix ({date})</strong>
          <div className="text-secondary-xs">
            Reconciles today&apos;s scheduled roster crew against logged activities and closed PM tasks.
          </div>
        </div>
        <div className="row-wrap" style={{ gap: 6 }}>
          <Badge tone="ok">{onDutyCount} on duty</Badge>
          {extraActiveCount > 0 && (
            <Badge tone="info">+{extraActiveCount} standby / off-duty active</Badge>
          )}
          {idleOnDutyCount > 0 && (
            <Badge tone="warn">
              ⚠️ {idleOnDutyCount} on-duty operator{idleOnDutyCount === 1 ? '' : 's'} with 0 logs yet
            </Badge>
          )}
        </div>
      </div>

      {dutyMatrix.length === 0 ? (
        <div className="text-secondary-sm">No operators scheduled on duty or standby for {date}.</div>
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
            {visibleDutyRows.map((row) => {
              const hasOutput = row.logsCount > 0 || row.pmsClosedToday > 0;
              const canLogForThisOp = isAdmin || (canLogActivity && currentOperatorId === row.op.id);
              const isFiltered = filterOpId === row.op.id;
              return (
                <div
                  key={row.op.id}
                  className="card stack-xs"
                  style={{
                    padding: '8px 10px',
                    background: isFiltered ? 'var(--info-bg)' : 'var(--surface-muted)',
                    borderColor: isFiltered
                      ? 'var(--accent)'
                      : hasOutput
                        ? 'var(--ok-border)'
                        : row.isOnDuty
                          ? 'var(--warn-border)'
                          : 'var(--border)',
                  }}
                >
                  <div className="row-between" style={{ alignItems: 'start' }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="font-bold" style={{ fontSize: 13 }}>{row.op.full_name}</div>
                      <div className="text-secondary-xs">
                        {row.shift ? row.shift.code : 'Unscheduled'} ·{' '}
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
                        ? `✓ ${row.logsCount} log${row.logsCount === 1 ? '' : 's'}${row.pmsClosedToday ? ` + ${row.pmsClosedToday} PM` : ''}`
                        : '⚠️ 0 logs'}
                    </Badge>
                  </div>
                  <div className="row-between text-secondary-xs">
                    <span>Last: {row.lastTimestamp ? fmtTimeManila(row.lastTimestamp) : '—'}</span>
                    <div className="row-xs">
                      <button
                        type="button"
                        className="btn btn-xs"
                        onClick={() => onToggleFilterOp(isFiltered ? '' : row.op.id)}
                      >
                        {isFiltered ? 'Clear Filter' : 'Filter Feed'}
                      </button>
                      {canLogForThisOp && (
                        <button
                          type="button"
                          className="btn btn-primary btn-xs"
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
          {dutyMatrix.length > matrixPreviewCount && (
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <button
                type="button"
                className="btn btn-sm"
                style={{ width: 'auto' }}
                onClick={onToggleExpanded}
              >
                {matrixExpanded
                ? 'Show fewer operators ▲'
                : `Show all ${onDutyCount} on-duty${extraActiveCount > 0 ? ` + ${extraActiveCount} standby/active` : ''} operators ▾`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
