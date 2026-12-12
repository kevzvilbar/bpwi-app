'use client';

import { useCallback, useState } from 'react';
import type { ChartRow, ChartSeries } from '@/lib/chart-utils';
import ChartDetailDialog, { SeriesChips } from './ChartDetailDialog';
import PlotSvg from './PlotSvg';
import { ExpandIcon } from './chart-icons';

interface PaviaChartCardProps {
  title: string;
  subtitle?: string;
  rows: readonly ChartRow[];
  series: readonly ChartSeries[];
  stacked?: boolean;
  /** Big number shown above the chart, e.g. total delivered. */
  headline?: { value: string; caption: string };
  formatValue: (n: number) => string;
  formatAxis?: (n: number) => string;
}

/**
 * Compact chart card with toggleable series and an "Expand" button that opens the detail dialog
 * (full-screen capable, table view, per-series stats, CSV export).
 */
export default function PaviaChartCard({ title, subtitle, rows, series, stacked, headline, formatValue, formatAxis }: PaviaChartCardProps) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [open, setOpen] = useState(false);

  const toggle = useCallback(
    (key: string) =>
      setHidden((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else if (series.length - prev.size > 1) next.add(key); // always keep at least one series on
        return next;
      }),
    [series.length],
  );

  const visible = series.filter((s) => !hidden.has(s.key));

  return (
    <section className="pc-card" aria-label={title}>
      <div className="pc-card-head">
        <div className="pc-card-titles">
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <button type="button" className="pc-icon-btn" aria-label={`Expand ${title}`} title="Expand" onClick={() => setOpen(true)}>
          <ExpandIcon />
        </button>
      </div>

      {headline && (
        <div className="pc-headline">
          <strong>{headline.value}</strong>
          <span>{headline.caption}</span>
        </div>
      )}

      {series.length > 1 || stacked ? <SeriesChips series={series} hidden={hidden} onToggle={toggle} /> : null}

      <PlotSvg
        rows={rows}
        series={visible}
        kind="bar"
        stacked={stacked}
        formatValue={formatValue}
        formatAxis={formatAxis}
        ariaLabel={`${title} chart`}
      />

      {open && (
        <ChartDetailDialog
          title={title}
          subtitle={subtitle}
          rows={rows}
          series={series}
          stacked={stacked}
          formatValue={formatValue}
          formatAxis={formatAxis}
          hidden={hidden}
          onToggleSeries={toggle}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}
