import type { AreaReportSection, OutageEvent } from '@/lib/area-report';
import { fmtTimeManila, formatShortDayDate, toManilaInput } from '@/lib/date';

type OpenOutage = AreaReportSection['current']['outages']['stillDown'][number];

const siteKey = (site: string) => site.trim().replace(/\s+/g, ' ').toLowerCase();

const opens = (ev: OutageEvent, open: OpenOutage) =>
  ev.event === 'shutdown' && siteKey(ev.site) === siteKey(open.site) && Date.parse(ev.at) === open.at;

export default function OutageHistory({ sec }: { sec: AreaReportSection }) {
  const { events, stillDown } = sec.current.outages;
  // Shutdowns that began before this period have no row of their own, so they are listed under the table.
  const carried = stillDown.filter((open) => !events.some((ev) => opens(ev, open)));
  if (!events.length && !carried.length) return null;
  return (
    <div className="ar-block">
      <h3 className="ar-block-title">Shutdowns &amp; restorations · {sec.label}</h3>
      {events.length > 0 && (
        <table className="ar-table ar-events">
          <thead>
            <tr><th scope="col">Date and time</th><th scope="col">Site</th><th scope="col">Event</th><th scope="col">Cause or action</th></tr>
          </thead>
          <tbody>
            {events.map((ev, i) => (
              <tr key={i}>
                <td>{ev.date}<br />{ev.at ? fmtTimeManila(ev.at) : '—'}</td>
                <td>{ev.site || '—'}</td>
                <td className={ev.event === 'shutdown' ? 'is-down' : 'is-restored'}>
                  {ev.event === 'shutdown' ? 'Shutdown' : 'Restoration'}
                  {stillDown.some((open) => opens(ev, open)) && <><br />Not restored</>}
                </td>
                <td>{ev.cause || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {carried.map((open) => (
        <p key={`${open.site}-${open.at}`} className="ar-block-note">
          <strong>{open.site}</strong>: shut down {formatShortDayDate(toManilaInput(new Date(open.at)).slice(0, 10))}, {fmtTimeManila(new Date(open.at).toISOString())}. Not restored by the report cutoff.
        </p>
      ))}
    </div>
  );
}
