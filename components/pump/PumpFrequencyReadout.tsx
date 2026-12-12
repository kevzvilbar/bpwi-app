'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/ui';
import PumpFrequencyChart, { formatPumpTime, PumpSwatch } from '@/components/pump/PumpFrequencyChart';
import { CloseIcon, DownloadIcon, ExitFullscreenIcon, ExpandIcon, FullscreenIcon } from '@/components/pavia-plant/charts/chart-icons';
import { formatHz, type PumpFreqLatest, type PumpFreqTimeline } from '@/lib/pump-freq-timeline';
import { isStopped, lastDelta, loadPercent, timelineToCsv } from '@/lib/pump-freq-view';

function downloadCsv(name: string, csv: string) {
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pump-frequency'}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Tiles({ timeline, latest }: { timeline: PumpFreqTimeline | null; latest: readonly PumpFreqLatest[] }) {
  return (
    <div className="pf-tiles">
      {latest.map((l, i) => {
        const delta = timeline ? lastDelta(timeline, l.key) : null;
        const pct = loadPercent(l.hz);
        return (
          <div key={l.key} className="pf-tile">
            <div className="pf-tile-head">
              <PumpSwatch index={i} />
              <span className="pf-tile-label">{l.label}</span>
              {isStopped(l.hz) && <span className="pf-stopped">Stopped</span>}
            </div>
            <div className="pf-tile-value">{l.hz === null ? '—' : `${formatHz(l.hz)} Hz`}</div>
            <svg className="pf-meter" viewBox="0 0 100 4" preserveAspectRatio="none" role="img" aria-label={`${pct}% of 60 Hz`}>
              <rect width="100" height="4" rx="2" className="pf-meter-track" />
              <rect width={pct} height="4" rx="2" className="pf-meter-fill" />
            </svg>
            <div className="pf-tile-sub">
              {l.hz === null
                ? 'No readings in this period'
                : l.lastChangeAt === null
                  ? 'No change in this period'
                  : `Changed ${formatPumpTime(l.lastChangeAt)}`}
            </div>
            {delta && delta.delta !== 0 && (
              <div className={`pf-tile-delta ${delta.delta > 0 ? 'is-up' : 'is-down'}`}>
                {delta.delta > 0 ? '▲' : '▼'} {formatHz(Math.abs(delta.delta))} Hz since previous
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function FullscreenDialog({
  title,
  controls,
  timeline,
  latest,
  onClose,
}: {
  title: string;
  controls?: ReactNode;
  timeline: PumpFreqTimeline;
  latest: readonly PumpFreqLatest[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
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

  return (
    <dialog
      ref={ref}
      className="pc-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="pc-dialog-shell">
        <header className="pc-dialog-head">
          <div className="pc-dialog-titles">
            <h2 id={titleId}>{title}</h2>
            <p>Set frequency (Hz) of each VFD pump, from Pump Monitoring logs</p>
          </div>
          <div className="pc-dialog-tools">
            <button type="button" className="pc-icon-btn" aria-label="Download CSV" title="Download CSV" onClick={() => downloadCsv(title, timelineToCsv(timeline, formatPumpTime))}>
              <DownloadIcon />
            </button>
            {canFullscreen && (
              <button
                type="button"
                className="pc-icon-btn"
                aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
                title={isFullscreen ? 'Exit full screen' : 'Full screen'}
                onClick={toggleFullscreen}
              >
                {isFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
              </button>
            )}
            <button type="button" className="pc-icon-btn" aria-label="Close" title="Close" onClick={() => ref.current?.close()}>
              <CloseIcon />
            </button>
          </div>
        </header>
        <div className="pc-dialog-body pf-dialog-body">
          {controls && <div className="pf-dialog-controls">{controls}</div>}
          <Tiles timeline={timeline} latest={latest} />
          <PumpFrequencyChart timeline={timeline} detail />
        </div>
      </div>
    </dialog>
  );
}

/**
 * Latest set frequency per pump plus the step chart, shared by the monitor window and the site tab.
 * "Expand" opens a larger view (full-screen capable, CSV export) that keeps the same range controls.
 */
export default function PumpFrequencyReadout({
  timeline,
  latest,
  title = 'Pump frequency',
  controls,
}: {
  timeline: PumpFreqTimeline | null;
  latest: readonly PumpFreqLatest[];
  /** Heading of the expanded view, e.g. the site name. */
  title?: string;
  /** Range / site pickers, repeated inside the expanded view. */
  controls?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const hasData = Boolean(timeline && timeline.range);
  return (
    <>
      {hasData && (
        <div className="pf-actions">
          <button type="button" className="btn btn-sm pf-expand" onClick={() => setOpen(true)}>
            <ExpandIcon /> Expand
          </button>
        </div>
      )}
      <Tiles timeline={timeline} latest={latest} />
      {timeline && timeline.range ? (
        <PumpFrequencyChart timeline={timeline} />
      ) : (
        <EmptyState compact title="No readings in this period." description="Try a longer range." />
      )}
      {open && timeline && (
        <FullscreenDialog title={title} controls={controls} timeline={timeline} latest={latest} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
