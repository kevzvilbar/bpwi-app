'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { addIsoDays, manilaToday } from '@/lib/date';
import { resolvePumpVfdConfig } from '@/lib/pump-vfd';
import {
  buildPumpFreqTimeline,
  formatHz,
  summarizeLatest,
  type PumpFreqSource,
} from '@/lib/pump-freq-timeline';
import { EmptyState, SegmentedTabs, SlideOver } from '@/components/ui';
import PumpFrequencyChart, { formatPumpTime } from '@/components/pump/PumpFrequencyChart';

const HISTORY_DAYS = 30;
const TOOLBAR_STYLE = { gap: 8, alignItems: 'center' } as const;
const VALUE_STYLE = { fontSize: 'var(--text-xl)' } as const;
const DEFAULT_SITE = 'Pavia Plant';
const RANGES = [
  { id: '1', label: '24 hours' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
] as const;
type RangeId = (typeof RANGES)[number]['id'];

type HistoryRow = PumpFreqSource & { site: string };

export interface PumpFrequencyMonitorModalProps {
  open: boolean;
  onClose: () => void;
  /** Site to show first; falls back to Pavia Plant, then the first site with readings. */
  initialSite?: string;
}

/** Dedicated monitoring window: how each pump's VFD set frequency has moved, per site. */
export default function PumpFrequencyMonitorModal({ open, onClose, initialSite }: PumpFrequencyMonitorModalProps) {
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [error, setError] = useState(false);
  const [site, setSite] = useState<string | null>(null);
  const [range, setRange] = useState<RangeId>('7');

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError(false);
    void (async () => {
      try {
        const { data, error: err } = await supabaseBrowser()
          .from('daily_activities')
          .select('id, site_or_well, started_at, created_at, details')
          .eq('activity_type', 'pump_monitoring')
          .gte('activity_date', addIsoDays(manilaToday(), -HISTORY_DAYS))
          .order('created_at', { ascending: true })
          .limit(2000);
        if (!active) return;
        if (err || !data) {
          setError(true);
          return;
        }
        setRows(
          (data as unknown as Array<{
            id: string;
            site_or_well: string | null;
            started_at: string | null;
            created_at: string;
            details: Record<string, unknown> | null;
          }>)
            .filter((r) => r.site_or_well && resolvePumpVfdConfig(r.site_or_well).fields.length > 0)
            .map((r) => ({ id: r.id, site: r.site_or_well!, at: r.started_at ?? r.created_at, details: r.details })),
        );
      } catch {
        if (active) setError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [open]);

  const sites = useMemo(() => {
    const names = [...new Set((rows ?? []).map((r) => r.site))];
    return names.sort((a, b) => (a === DEFAULT_SITE ? -1 : b === DEFAULT_SITE ? 1 : a.localeCompare(b)));
  }, [rows]);

  const activeSite =
    site && sites.includes(site)
      ? site
      : initialSite && sites.includes(initialSite)
        ? initialSite
        : (sites[0] ?? null);

  const timeline = useMemo(() => {
    if (!activeSite || !rows) return null;
    const cutoff = Date.now() - Number(range) * 24 * 60 * 60 * 1000;
    const specs = resolvePumpVfdConfig(activeSite).fields.map((f) => ({
      key: f.key,
      label: f.label.replace(/ Set Freq\. \(Hz\)$/, ''),
    }));
    const inRange = rows.filter((r) => r.site === activeSite && Date.parse(r.at) >= cutoff);
    return buildPumpFreqTimeline(inRange, specs);
  }, [rows, activeSite, range]);

  const latest = useMemo(() => (timeline ? summarizeLatest(timeline) : []), [timeline]);

  return (
    <SlideOver
      open={open}
      onClose={onClose}
      title="Pump Frequency Monitor"
      titleId="pump-frequency-monitor-title"
      subtitle="Set frequency (Hz) of each VFD pump, from Pump Monitoring logs"
      size="lg"
    >
      <div className="stack-md">
        <div className="row-wrap" style={TOOLBAR_STYLE}>
          {sites.length > 1 && (
            <select
              className="input"
              aria-label="Site"
              value={activeSite ?? ''}
              onChange={(e) => setSite(e.target.value)}
            >
              {sites.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          )}
          <SegmentedTabs
            ariaLabel="Time range"
            size="sm"
            items={RANGES.map((r) => ({ id: r.id, label: r.label }))}
            value={range}
            onChange={setRange}
          />
        </div>

        {error ? (
          <EmptyState compact title="Could not load pump readings." description="Check your connection and reopen this window." />
        ) : rows === null ? (
          <div className="text-secondary-xs" role="status">
            Loading pump readings…
          </div>
        ) : !activeSite ? (
          <EmptyState
            title="No pump frequency readings yet"
            description={`Log Pump Monitoring with VFD frequencies and they will appear here (last ${HISTORY_DAYS} days).`}
          />
        ) : (
          <>
            <div className="grid-3">
              {latest.map((l) => (
                <div key={l.key} className="field-subpanel stack-xs">
                  <div className="text-secondary-xs">{l.label}</div>
                  <div className="font-bold" style={VALUE_STYLE}>{l.hz === null ? '—' : `${formatHz(l.hz)} Hz`}</div>
                  <div className="text-secondary-xs">
                    {l.hz === null
                      ? 'No readings in this period'
                      : l.lastChangeAt === null
                        ? 'No change in this period'
                        : `Changed ${formatPumpTime(l.lastChangeAt)}`}
                  </div>
                </div>
              ))}
            </div>
            {timeline && timeline.range ? (
              <PumpFrequencyChart timeline={timeline} />
            ) : (
              <EmptyState compact title="No readings in this period." description="Try a longer range." />
            )}
          </>
        )}
      </div>
    </SlideOver>
  );
}
