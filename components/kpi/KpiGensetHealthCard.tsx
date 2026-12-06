'use client';

import { useMemo, useState } from 'react';
import { formatGensetTag, type GensetRow } from '@/lib/gensets';
import type { GensetStandbyVerdict } from '@/lib/genset-monitoring';
import { Badge, type BadgeTone } from '@/components/ui';
import type { KpiGensetHealthCounts, KpiGensetLogRow } from '@/components/kpi/useActivitiesKpiData';

const STANDBY_TONES: Record<GensetStandbyVerdict, BadgeTone> = {
  READY: 'ok',
  NEEDS_ATTENTION: 'warn',
  CRITICAL: 'danger',
};
const CARD_HEADER_BORDER = { borderBottom: '1px solid var(--border-light)' };

function OilLevelLabel({ oilLevel }: { oilLevel: string }) {
  return (
    <span
      style={{
        color:
          oilLevel === 'Critical / Empty'
            ? 'var(--danger-fg)'
            : oilLevel !== 'Normal / Full'
              ? 'var(--warn-fg)'
              : undefined,
        fontWeight: oilLevel !== 'Normal / Full' ? 700 : undefined,
      }}
    >
      {oilLevel}
    </span>
  );
}

interface KpiGensetHealthCardProps {
  gensetLogs: KpiGensetLogRow[];
  gensetHealthCounts: KpiGensetHealthCounts;
  gensets?: GensetRow[];
}

/** Renders the Recent Genset Fuel & Weekly PMS Logs card for desktop and mobile. */
export default function KpiGensetHealthCard({ gensetLogs, gensetHealthCounts, gensets = [] }: KpiGensetHealthCardProps) {
  const [selectedGensetId, setSelectedGensetId] = useState('');
  const filteredLogs = useMemo(
    () => (selectedGensetId ? gensetLogs.filter((l) => l.gensetId === selectedGensetId) : gensetLogs).slice(0, 12),
    [gensetLogs, selectedGensetId],
  );
  if (gensetLogs.length === 0) return null;

  return (
    <div className="card">
      <div className="card-pad-sm row-between-wrap" style={CARD_HEADER_BORDER}>
        <strong style={{ fontSize: 14 }}>Recent Genset Fuel &amp; PMS Logs</strong>
        <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
          {gensets.length > 0 && (
            <select
              className="input"
              aria-label="Filter logs by genset"
              value={selectedGensetId}
              onChange={(e) => setSelectedGensetId(e.target.value)}
              style={{ width: 'auto', minWidth: 150, fontSize: 12, padding: '3px 8px' }}
            >
              <option value="">All Gensets</option>
              {gensets.map((g) => (
                <option key={g.id} value={g.id}>
                  {formatGensetTag(g)}
                </option>
              ))}
            </select>
          )}
          {gensetHealthCounts.totalChecklist > 0 && (
            <>
              <Badge tone="ok" size="sm">Ready: {gensetHealthCounts.ready}</Badge>
              {gensetHealthCounts.attention > 0 && <Badge tone="warn" size="sm">Attention: {gensetHealthCounts.attention}</Badge>}
              {gensetHealthCounts.critical > 0 && <Badge tone="danger" size="sm">Critical: {gensetHealthCounts.critical}</Badge>}
            </>
          )}
        </div>
      </div>
      <div className="responsive-table-wrap scroll-x">
        <table className="data-table data-table-sticky">
          <thead>
            <tr style={{ textAlign: 'left', whiteSpace: 'nowrap' }}>
              <th>Date</th>
              <th>Station / Unit</th>
              <th>Cause / Mode</th>
              <th className="text-right">Initial Fuel</th>
              <th className="text-right">Refilled (L)</th>
              <th className="text-right">Final Fuel</th>
              <th>Run / Oil</th>
              <th className="text-right">Hr Meter</th>
              <th>Standby Health</th>
            </tr>
          </thead>
          <tbody>
            {filteredLogs.map((g) => (
              <tr key={g.id}>
                <td className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>{g.date}</td>
                <td style={{ fontWeight: 600 }}>
                  {g.station} · {g.site}
                  {g.gensetTag && (
                    <span style={{ display: 'block', fontSize: 11, color: 'var(--accent)' }}>{g.gensetTag}</span>
                  )}
                </td>
                <td>{g.cause}</td>
                <td className="tabular-nums text-right" style={{ whiteSpace: 'nowrap' }}>{g.initialFuel ?? '—'}</td>
                <td
                  className="tabular-nums text-right"
                  style={{ whiteSpace: 'nowrap', color: g.refilledLiters !== null ? 'var(--ok-fg)' : undefined, fontWeight: g.refilledLiters !== null ? 700 : undefined }}
                >
                  {g.refilledLiters !== null ? `+${g.refilledLiters}` : '—'}
                </td>
                <td className="tabular-nums text-right font-bold" style={{ whiteSpace: 'nowrap' }}>{g.finalFuel ?? '—'}</td>
                <td className="text-xs">
                  {g.runSummary || g.oilLevel ? (
                    <>
                      {g.runSummary && <span>{g.runSummary}</span>}
                      {g.runSummary && g.oilLevel && <span> · </span>}
                      {g.oilLevel && <OilLevelLabel oilLevel={g.oilLevel} />}
                    </>
                  ) : '—'}
                </td>
                <td className="tabular-nums text-right" style={{ whiteSpace: 'nowrap' }}>{g.runningHours ?? '—'}</td>
                <td title={g.findingsText || undefined}>
                  {g.standbyLabel && g.standbyVerdict ? (
                    <Badge tone={STANDBY_TONES[g.standbyVerdict]} size="sm">{g.standbyLabel}</Badge>
                  ) : <span className="text-muted-xs">—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="responsive-cards" style={{ padding: 12 }}>
        {filteredLogs.map((g) => (
          <div
            key={g.id}
            className="card"
            style={{ padding: 10, display: 'grid', gap: 6, background: 'var(--surface-muted)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
              <div>
                <div className="font-bold" style={{ fontSize: 13 }}>
                  {g.station} · {g.site}
                  {g.gensetTag ? ` · ${g.gensetTag}` : ''}
                </div>
                <div className="text-secondary-xs">{g.date} · {g.cause}</div>
              </div>
              {g.standbyLabel && g.standbyVerdict && (
                <Badge tone={STANDBY_TONES[g.standbyVerdict]} size="sm">{g.standbyLabel}</Badge>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 6, fontSize: 12 }}>
              <div>
                <div className="text-secondary-xs">Fuel (Init → Final)</div>
                <div className="font-bold tabular-nums">{g.initialFuel ?? '—'} → {g.finalFuel ?? '—'}</div>
              </div>
              <div>
                <div className="text-secondary-xs">Refilled (L)</div>
                <div
                  className="font-bold tabular-nums"
                  style={{ color: g.refilledLiters !== null ? 'var(--ok-fg)' : undefined }}
                >
                  {g.refilledLiters !== null ? `+${g.refilledLiters}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-secondary-xs">Hr Meter</div>
                <div className="font-bold tabular-nums">{g.runningHours ?? '—'}</div>
              </div>
              <div>
                <div className="text-secondary-xs">Run / Oil</div>
                <div>
                  {g.runSummary || g.oilLevel ? (
                    <>
                      {g.runSummary && <span>{g.runSummary}</span>}
                      {g.runSummary && g.oilLevel && <span> · </span>}
                      {g.oilLevel && <OilLevelLabel oilLevel={g.oilLevel} />}
                    </>
                  ) : '—'}
                </div>
              </div>
            </div>
            {g.findingsText && (
              <div className="text-secondary-xs">{g.findingsText}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
