'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Filter, Plus, RefreshCw, Waves } from 'lucide-react';
import { fetchPaviaShiftHistory } from '@/lib/pavia-shift-history-api';
import type { Database } from '@/lib/supabase/database.types';
import { formatDateOnly, fmtTimeManila } from '@/lib/date';
import { BAG_FILTER_ACTIVITY_TYPE, PAVIA_BAG_FILTER_HOUSINGS } from '@/lib/bag-filter';
import { PAVIA_MMF_UNITS } from '@/lib/backwash-units';

type Entry = Database['public']['Functions']['pavia_shift_history']['Returns'][number];
const equipment = [
  { task: BAG_FILTER_ACTIVITY_TYPE, title: 'Bag filter replacement', units: PAVIA_BAG_FILTER_HOUSINGS, Icon: Filter },
  { task: 'backwash', title: 'MMF backwash', units: PAVIA_MMF_UNITS, Icon: Waves },
];
const otherTasks = [
  ['water_sampling', 'Water sample'], ['pump_monitoring', 'Pump monitoring'],
  ['chlorine_refill', 'Chlorine refill'], ['chemical_dosing', 'PAC / polymer dosing'],
  ['desludging', 'Desludging'],
];

export function Recorded({ entry, today }: { entry?: Pick<Entry, 'log_date' | 'finished_at'>; today: string }) {
  if (!entry) return <span className="shift-unknown">No log found</span>;
  const days = Math.round((Date.parse(today) - Date.parse(entry.log_date)) / 86400000);
  const age = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days > 1 ? days + ' days ago' : '';
  return (
    <time dateTime={entry.finished_at ?? entry.log_date}>
      <b>{age}</b> {formatDateOnly(entry.log_date)}
      {entry.finished_at && <span className="shift-clock"> · {fmtTimeManila(entry.finished_at)}</span>}
    </time>
  );
}

export default function PaviaShiftHistory({ today, revision = 0, onLog }: {
  today: string;
  revision?: number;
  onLog?: (type: string) => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let active = true;
    let request = 0;
    async function load() {
      const current = ++request;
      setBusy(true);
      try {
        const result = await fetchPaviaShiftHistory();
        if (!active || current !== request) return;
        if (result.error || !Array.isArray(result.data)) {
          if (['PGRST202', '42883'].includes(result.error?.code ?? '')) {
            setError('Shift history needs database migration 095. Please contact your administrator.');
            return;
          }
          throw new Error('History unavailable');
        }
        setRows(result.data);
        setError('');
      } catch {
        if (active && current === request) setError('Could not refresh shift history. Check your connection and retry.');
      } finally {
        if (active && current === request) setBusy(false);
      }
    }
    const reload = () => { if (!document.hidden) void load(); };
    void load();
    window.addEventListener('online', reload);
    window.addEventListener('bpwi-offline-activity-synced', reload);
    document.addEventListener('visibilitychange', reload);
    return () => {
      active = false;
      window.removeEventListener('online', reload);
      window.removeEventListener('bpwi-offline-activity-synced', reload);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [today, refresh, revision]);

  return (
    <section className="card shift-history no-print" aria-label="Pavia shift history" aria-busy={busy}>
      <div className="shift-history-title">
        <strong>Last logged at Pavia</strong>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setRefresh(n => n + 1)}>
          <RefreshCw size={15} aria-hidden="true" /> {busy ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {error && <p role="status">{error} {rows && 'Showing the previous results.'}</p>}
      {rows && <>
        {equipment.map(({ task, title, units, Icon }) => {
          const matches = rows.filter(row => row.task === task).sort((a, b) =>
            b.log_date.localeCompare(a.log_date) || (b.finished_at ?? '').localeCompare(a.finished_at ?? '')
          );
          const latest = matches[0];
          const names = matches.filter(row => row.log_date === latest.log_date && row.finished_at === latest.finished_at)
            .map(row => row.unit_name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
          return (
            <div className="shift-equipment" key={task}>
              <details>
                <summary>
                  <Icon size={20} aria-hidden="true" />
                  <span>
                    <strong>{title}</strong>
                    <Recorded entry={latest} today={today} />
                    <small>{latest ? names.join(', ') || 'Unit unspecified' : 'View all units'}</small>
                  </span>
                  <ChevronDown size={18} aria-hidden="true" />
                </summary>
                <dl>
                  {units.map(unit => (
                    <div key={unit}>
                      <dt>{unit}</dt>
                      <dd><Recorded entry={matches.find(row => row.unit_name === unit)} today={today} /></dd>
                    </div>
                  ))}
                </dl>
              </details>
              {onLog && <button className="btn btn-sm" type="button" aria-label={'Log ' + title} onClick={() => onLog(task)}>
                <Plus size={15} aria-hidden="true" />Log
              </button>}
            </div>
          );
        })}
        <details className="shift-other">
          <summary>Water checks, chemicals &amp; desludging <ChevronDown size={18} aria-hidden="true" /></summary>
          <dl>
            {otherTasks.map(([task, label]) => (
              <div key={task}><dt>{label}</dt><dd><Recorded entry={rows.find(row => row.task === task)} today={today} /></dd></div>
            ))}
          </dl>
        </details>
        <div className="shift-footnote">All shifts · Submitted and verified logs · Manila time</div>
      </>}
    </section>
  );
}
