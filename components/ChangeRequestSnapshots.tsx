import type { ReactNode } from 'react';
import { formatDateOnly } from '@/lib/date';
import type { ChangeRequestItem } from '@/lib/profile';
import { findOffShift, formatShiftCode, isOffPartnerArea } from '@/lib/roster-helpers';
import type { ChangeRequestSnap as Snap } from './ChangeRequestDialogs';

type Shift = { id: string; code: string; description?: string | null; background_color: string; text_color: string; is_off?: boolean };
type Area = { id: string; code: string; name?: string | null; category?: string; background_color: string; text_color: string };
type Op = { id: string; full_name: string; position?: string | null };

export type RequestDirectory = { operators: Op[]; shifts: Shift[]; areas: Area[] };

const dash = <span className="u-color-var-text-muted">—</span>;

/** Keep the table, mobile cards and override dialog on the same snapshot formatting. */
export function createRequestSnapshots(p: RequestDirectory) {
  const opMap = new Map(p.operators.map((o) => [o.id, o.full_name]));
  const shiftMap = new Map(p.shifts.map((s) => [s.id, s]));
  const areaMap = new Map(p.areas.map((a) => [a.id, a]));
  const offShift = findOffShift(p.shifts.map((s) => ({ ...s, is_off: Boolean(s.is_off) })));

  function renderShiftBadge(shiftId: string | null | undefined, areaId: string | null | undefined, emptyLabel = 'Off / Cleared') {
    if (!shiftId && !areaId) return <span className="u-color-var-text-muted">{emptyLabel}</span>;
    const s = shiftId ? shiftMap.get(shiftId) : null;
    const a = areaId ? areaMap.get(areaId) : null;
    const isOffArea = Boolean(a && isOffPartnerArea({ code: a.code, category: a.category ?? '' }));
    const effShift = isOffArea ? (offShift ?? s) : s;

    return (
      <span
        className={isOffArea ? 'request-shift cell-leave' : 'request-shift'}
        style={{
          backgroundColor: isOffArea ? (offShift?.background_color ?? s?.background_color ?? '#f8fafc') : s?.background_color,
          color: isOffArea ? (a?.text_color ?? offShift?.text_color) : s?.text_color,
        }}
      >
        {formatShiftCode(effShift?.code) || 'Off'}
        {a && !isOffArea && <span className="u-opacity-0-85">· {a.code}</span>}
        {a && isOffArea && effShift && formatShiftCode(effShift.code) !== a.code && <span className="u-opacity-0-85">· {a.code}</span>}
      </span>
    );
  }

  const names = (ids?: string[] | null) => (ids && ids.length ? ids.map((id) => opMap.get(id) ?? 'Unknown').join(', ') : null);
  const range = (start?: string | null, end?: string | null) =>
    start ? (end && end !== start ? `${formatDateOnly(start)} – ${formatDateOnly(end)}` : formatDateOnly(start)) : null;

  /** Renders a state snapshot (original or live) for any target table. */
  function renderSnapshot(item: ChangeRequestItem, s: Snap | null | undefined, emptyLabel: string): ReactNode {
    if (item.target_table === 'schedule_assignments') return renderShiftBadge(s?.shift_type_id, s?.area_code_id, emptyLabel);
    if (item.target_table === 'standby_assignments') return s?.standby_type ? <strong>{s.standby_type}</strong> : <span className="u-color-var-text-muted">{emptyLabel}</span>;
    if (!s || Object.keys(s).length === 0) return dash;
    if (item.target_table === 'pm_tasks') {
      const who = names(s.assigned_operator_ids);
      return (
        <div>
          <strong>{s.title ?? 'PM Task'}</strong>
          {s.status ? ` (${s.status})` : ''}
          {s.scheduled_date && <div className="request-detail">{formatDateOnly(s.scheduled_date)}</div>}
          {who && <div className="request-detail">Assigned: {who}</div>}
        </div>
      );
    }
    return (
      <div>
        <strong>{s.leave_code ?? 'Leave'}</strong>
        {range(s.start_date, s.end_date) && <div className="request-detail">{range(s.start_date, s.end_date)}</div>}
      </div>
    );
  }

  function renderProposed(item: ChangeRequestItem): ReactNode {
    if (item.action === 'delete') return <span className="u-color-var-danger-font-weight-700">Delete{item.target_table === 'schedule_assignments' ? ' assignment' : ''}</span>;
    return renderSnapshot(
      item,
      {
        shift_type_id: item.shift_type_id,
        area_code_id: item.area_code_id,
        standby_type: item.standby_type ?? 'OC',
        title: item.pm_title ?? 'PM Task',
        status: item.pm_status ?? 'planned',
        scheduled_date: item.schedule_date,
        assigned_operator_ids: item.pm_assigned_operator_ids,
        leave_code: item.leave_code ?? 'Leave',
        start_date: item.leave_start_date ?? item.schedule_date,
        end_date: item.leave_end_date ?? item.schedule_date,
      },
      'Off / Cleared',
    );
  }

  const categoryLabel = (t: ChangeRequestItem['target_table']) =>
    t === 'schedule_assignments' ? 'Schedule' : t === 'standby_assignments' ? 'Standby (OC)' : t === 'pm_tasks' ? 'PM Task' : 'Leave';

  function renderDate(item: ChangeRequestItem) {
    if (item.target_table === 'leave_records') return range(item.leave_start_date ?? item.schedule_date, item.leave_end_date ?? item.schedule_date) ?? 'N/A';
    return item.schedule_date ? formatDateOnly(item.schedule_date) : 'N/A';
  }

  function renderLive(item: ChangeRequestItem): ReactNode {
    if (item.conflict_reason === 'target_missing') return <span className="u-color-var-danger-font-weight-700">Deleted</span>;
    return renderSnapshot(item, item.live_state as Snap | null, 'Empty cell');
  }

  return { opMap, categoryLabel, renderDate, renderSnapshot, renderProposed, renderLive };
}
