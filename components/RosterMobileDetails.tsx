import { Badge } from '@/components/ui';
import { formatShortDayDate } from '@/lib/date';
import { formatRosterCellLabel, type Shift } from '@/lib/roster-helpers';
import { mobileCell, mobileCoverage, type MobileRosterProps } from './roster-mobile';

type ViewProps = { roster: MobileRosterProps; offShift?: Shift };

export function RosterMonth({ roster: p, offShift, activeDate, setSelectedDate }: ViewProps & {
  activeDate: string;
  setSelectedDate: (date: string) => void;
}) {
  const leadingBlanks = p.days[0]?.dow ?? 0;
  return (
    <div className="u-display-grid-gap-10px">
      <div className="card roster-calendar">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => (
          <div key={i} className="roster-calendar-weekday">
            {w}
          </div>
        ))}
        {Array.from({ length: leadingBlanks }).map((_, i) => (
          <div key={`b${i}`} />
        ))}
        {p.days.map((d) => {
          const isSel = d.date === activeDate;
          const { duty: dutyCnt, sb: sbCnt } = mobileCoverage(p, d.date);
          return (
            <button
              key={d.date}
              onClick={() => setSelectedDate(d.date)}
              className="roster-calendar-day"
              aria-pressed={isSel}
              data-today={d.date === p.today}
            >
              <span className="u-font-size-12-5px-font-weight-700">{d.dayNum}</span>
              <span className="roster-mobile-detail">
                {dutyCnt}d{sbCnt ? ` · ${sbCnt} SB` : ''}
              </span>
            </button>
          );
        })}
      </div>

      <div className="u-font-size-13-5px-font-weight-700">Assignments for {formatShortDayDate(activeDate)}</div>
      <div className="card mobile-roster-list">
        {p.operators.map((op) => {
          const vis = mobileCell(p, offShift, op.id, activeDate);
          const { effShift, isOffArea, area: a, standby: sb } = vis;
          const pillLabel = formatRosterCellLabel(effShift, a, { emptyLabel: '—' });
          return (
            <div
              key={op.id}
              className={`mobile-roster-row${sb ? ' is-standby' : ''}`}
            >
              <span className="truncate u-font-size-13-5px-font-weight-600">{op.full_name}</span>
              <div className="mobile-roster-row-actions">
                {sb && <Badge tone="violet" size="sm">{sb.standby_type}</Badge>}
                <button
                  type="button"
                  disabled={!p.canEdit}
                  onClick={() => { if (p.canEdit) p.onCellTap(op.id, activeDate); }}
                  className={`mobile-shift-pill ${vis.isWorking ? 'is-work' : 'is-off'}${isOffArea ? ' cell-leave' : ''}`}
                  style={vis.style}
                >
                  {pillLabel}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function RosterTimeline({ roster: p, offShift, activeOpId, setSelectedOpId }: ViewProps & {
  activeOpId: string;
  setSelectedOpId: (id: string) => void;
}) {
  const op = p.operators.find((o) => o.id === activeOpId);
  return (
    <div className="u-display-grid-gap-8px">
      <select
        className="input"
        aria-label="Select operator for timeline"
        value={activeOpId}
        onChange={(e) => setSelectedOpId(e.target.value)}
      >
        {p.operators.map((o) => (
          <option key={o.id} value={o.id}>
            {o.full_name}
            {o.id === p.operatorId ? ' (Me)' : ''}
          </option>
        ))}
      </select>

      {activeOpId && (
        <div className="card mobile-roster-list">
          {p.days.map((d) => {
            const vis = mobileCell(p, offShift, activeOpId, d.date);
            const { effShift, isOffArea, area: a, standby: sb } = vis;
            const pillLabel = formatRosterCellLabel(effShift, a, { emptyLabel: p.canEdit ? 'Assign' : '—' });

            return (
              <div
                key={d.date}
                className={`mobile-roster-row${sb ? ' is-standby' : ''}`}
                data-today={d.date === p.today}
              >
                <div className="u-min-width-0">
                  <div className="u-font-size-13px-font-weight-700">
                    {formatShortDayDate(d.date)}
                  </div>
                  {effShift?.description && (
                    <div className="text-secondary-xs truncate">{effShift.description}</div>
                  )}
                </div>
                <div className="mobile-roster-row-actions">
                  {sb && <Badge tone="violet" size="sm">{sb.standby_type}</Badge>}
                  <button
                    type="button"
                    disabled={!p.canEdit}
                    className={`mobile-shift-pill ${vis.isWorking ? 'is-work' : 'is-off'}${isOffArea ? ' cell-leave' : ''}`}
                    onClick={() => { if (p.canEdit) p.onCellTap(activeOpId, d.date); }}
                    style={vis.style}
                  >
                    {pillLabel}
                  </button>
                  {p.canEdit && op && (
                    <button
                      type="button"
                      className="mobile-row-menu-btn"
                      aria-label={`Actions for ${op.full_name} on ${d.date}`}
                      onClick={(e) => p.onCellMenu(op, d.date, { clientX: e.clientX, clientY: e.clientY })}
                    >
                      ⋯
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
