'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  isNum,
  rowsToCsv,
  rowTotal,
  slugify,
  summarizeSeries,
  summarizeTotals,
  type ChartRow,
  type ChartSeries,
} from '@/lib/chart-utils';
import PlotSvg, { shortDate, type PlotKind } from './PlotSvg';
import {
  BarsIcon,
  CloseIcon,
  DownloadIcon,
  ExitFullscreenIcon,
  FullscreenIcon,
  LineIcon,
  TableIcon,
} from './chart-icons';

export interface ChartDetailProps {
  title: string;
  subtitle?: string;
  rows: readonly ChartRow[];
  /** All series (visibility is controlled through `hidden`). */
  series: readonly ChartSeries[];
  stacked?: boolean;
  formatValue: (n: number) => string;
  formatAxis?: (n: number) => string;
  hidden: ReadonlySet<string>;
  onToggleSeries: (key: string) => void;
  onClose: () => void;
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="pc-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="pc-seg-btn" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SeriesChips({
  series,
  hidden,
  onToggle,
}: {
  series: readonly ChartSeries[];
  hidden: ReadonlySet<string>;
  onToggle: (key: string) => void;
}) {
  return (
    <div className="pc-chips" role="group" aria-label="Series">
      {series.map((s) => {
        const off = hidden.has(s.key);
        return (
          <button key={s.key} type="button" className="pc-chip" aria-pressed={!off} onClick={() => onToggle(s.key)}>
            <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true" focusable="false">
              <circle cx="4.5" cy="4.5" r="4.5" fill={off ? 'var(--border-strong)' : s.color} />
            </svg>
            {s.label}
          </button>
        );
      })}
    </div>
  );
}

function downloadCsv(name: string, csv: string) {
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slugify(name)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ChartDetailDialog({
  title,
  subtitle,
  rows,
  series,
  stacked = false,
  formatValue,
  formatAxis,
  hidden,
  onToggleSeries,
  onClose,
}: ChartDetailProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<PlotKind>('bar');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const canFullscreen = typeof document !== 'undefined' && typeof document.documentElement.requestFullscreen === 'function';

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!el.open && typeof el.showModal === 'function') el.showModal(); // native modal: focus trap, Esc, inert background
    else if (!el.open) el.setAttribute('open', '');
    const onFs = () => setIsFullscreen(document.fullscreenElement === el);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  const toggleFullscreen = () => {
    const el = ref.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch(() => undefined);
  };

  const visible = useMemo(() => series.filter((s) => !hidden.has(s.key)), [series, hidden]);
  const stats = useMemo(() => summarizeSeries(rows, visible), [rows, visible]);
  const totals = useMemo(() => (stacked && visible.length > 1 ? summarizeTotals(rows, visible) : null), [rows, visible, stacked]);
  const fmt = (n: number | null | undefined) => (isNum(n) ? formatValue(n) : '—');
  const avgLine = !stacked && stats.length === 1 ? stats[0].avg : null;
  const showTotalCol = stacked && visible.length > 1;
  const barLabel = stacked ? 'Stacked' : visible.length > 1 ? 'Grouped' : 'Bars';

  const tableRows = useMemo(() => [...rows].reverse(), [rows]);

  return (
    <dialog
      ref={ref}
      className="pc-dialog"
      aria-labelledby="pc-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="pc-dialog-shell">
        <header className="pc-dialog-head">
          <div className="pc-dialog-titles">
            <h2 id="pc-dialog-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="pc-dialog-tools">
            <Segmented
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: 'chart', label: <><BarsIcon />Chart</> },
                { value: 'table', label: <><TableIcon />Table</> },
              ]}
            />
            {view === 'chart' && (
              <Segmented
                label="Chart type"
                value={kind}
                onChange={setKind}
                options={[
                  { value: 'bar', label: <><BarsIcon />{barLabel}</> },
                  { value: 'line', label: <><LineIcon />Lines</> },
                ]}
              />
            )}
            <button type="button" className="pc-icon-btn" aria-label="Download CSV" title="Download CSV" onClick={() => downloadCsv(title, rowsToCsv(rows, visible, showTotalCol))}>
              <DownloadIcon />
            </button>
            {canFullscreen && (
              <button type="button" className="pc-icon-btn" aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'} title={isFullscreen ? 'Exit full screen' : 'Full screen'} onClick={toggleFullscreen}>
                {isFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
              </button>
            )}
            <button type="button" className="pc-icon-btn" aria-label="Close" title="Close" onClick={() => ref.current?.close()}>
              <CloseIcon />
            </button>
          </div>
        </header>

        <div className="pc-dialog-body">
          <SeriesChips series={series} hidden={hidden} onToggle={onToggleSeries} />

          <div className="pc-stats">
            {totals && (
              <div className="pc-stat pc-stat-total">
                <span className="pc-stat-label">Total</span>
                <strong>{fmt(totals.total)}</strong>
                <span className="pc-stat-sub">
                  avg {fmt(totals.avg)}/day{totals.peak ? ` · peak ${fmt(totals.peak.value)} on ${shortDate(totals.peak.date)}` : ''}
                </span>
                {totals.missing > 0 && <span className="pc-stat-warn">{totals.missing} {totals.missing === 1 ? 'day' : 'days'} with no data</span>}
              </div>
            )}
            {stats.map((s) => (
              <div key={s.key} className="pc-stat">
                <span className="pc-stat-label">
                  <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true" focusable="false"><circle cx="4.5" cy="4.5" r="4.5" fill={s.color} /></svg>
                  {s.label}
                </span>
                <strong>{fmt(s.total)}</strong>
                <span className="pc-stat-sub">
                  avg {fmt(s.avg)}/day{s.peak ? ` · peak ${fmt(s.peak.value)} on ${shortDate(s.peak.date)}` : ''}
                </span>
                {s.missing > 0 && <span className="pc-stat-warn">{s.missing} {s.missing === 1 ? 'day' : 'days'} with no data</span>}
              </div>
            ))}
          </div>

          {view === 'chart' ? (
            <div className="pc-dialog-plot">
              <PlotSvg
                rows={rows}
                series={visible}
                kind={kind}
                stacked={stacked}
                detail
                formatValue={formatValue}
                formatAxis={formatAxis}
                avg={avgLine}
                ariaLabel={`${title} chart`}
              />
            </div>
          ) : (
            <div className="pc-table-wrap">
              <table className="pc-table">
                <caption className="pc-sr">{title} by day, newest first</caption>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    {visible.map((s) => <th key={s.key} scope="col">{s.label}</th>)}
                    {showTotalCol && <th scope="col">Total</th>}
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((r) => {
                    const t = rowTotal(r, visible);
                    return (
                      <tr key={r.date}>
                        <th scope="row">{shortDate(r.date)}</th>
                        {visible.map((s) => {
                          const v = r.values[s.key];
                          return <td key={s.key} className={isNum(v) ? undefined : 'pc-td-empty'}>{isNum(v) ? formatValue(v) : '—'}</td>;
                        })}
                        {showTotalCol && <td className="pc-td-total">{t === null ? '—' : formatValue(t)}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
