'use client';

import { useEffect, useMemo, useState } from 'react';
import EscalationContacts, { type EscalationContact } from '@/components/EscalationContacts';
import { Badge } from '@/components/ui';
import { DEFAULT_STATION_CODE, formatShiftCode } from '@/lib/roster-helpers';
import { buildPrintDocumentTitle, printDocument } from '@/lib/print-document';

type Op = { id: string; full_name: string; position: string | null; phone_number: string | null; default_station: string | null };
type Shift = {
  id: string;
  code: string;
  description: string | null;
  start_time: string | null;
  end_time: string | null;
  background_color: string;
  text_color: string;
  is_off: boolean;
};
type Area = { id: string; code: string; name: string | null; category: string };
type Asg = { operator_id: string; shift_type_id: string | null; area_code_id: string | null };
type Standby = { operator_id: string; standby_type: string };

function toMinutes(t: string | null) {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

function isShiftActiveNow(todayShift: Shift | undefined, yesterdayShift: Shift | undefined, yesterdayIsLeave: boolean, nowMinutes: number) {
  if (todayShift && !todayShift.is_off) {
    const start = toMinutes(todayShift.start_time);
    const end = toMinutes(todayShift.end_time);
    if (start !== null && end !== null) {
      if (end > start && nowMinutes >= start && nowMinutes < end) return true;
      if (end <= start && nowMinutes >= start) return true;
    }
  }
  if (yesterdayShift && !yesterdayShift.is_off && !yesterdayIsLeave) {
    const start = toMinutes(yesterdayShift.start_time);
    const end = toMinutes(yesterdayShift.end_time);
    if (start !== null && end !== null && end <= start && nowMinutes < end) return true;
  }
  return false;
}

function manilaClockMinutes() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return (h % 24) * 60 + m;
}

export default function CallSheet(p: {
  today: string;
  nowMinutes: number;
  operators: Op[];
  shifts: Shift[];
  areas: Area[];
  assignments: Asg[];
  yesterdayAssignments: Asg[];
  standby: Standby[];
  /** Department heads / managers shown as escalation contacts (not on the roster). */
  heads?: EscalationContact[];
  error: string;
}) {
  const [search, setSearch] = useState('');
  const [onlyStandby, setOnlyStandby] = useState(false);
  const [nowMinutes, setNowMinutes] = useState(p.nowMinutes);

  useEffect(() => {
    setNowMinutes(manilaClockMinutes());
    const id = setInterval(() => setNowMinutes(manilaClockMinutes()), 60_000);
    return () => clearInterval(id);
  }, []);

  const asOfTime = `${String(Math.floor(nowMinutes / 60)).padStart(2, '0')}:${String(nowMinutes % 60).padStart(2, '0')}`;

  const shiftBy = useMemo(() => new Map(p.shifts.map((s) => [s.id, s])), [p.shifts]);
  const areaBy = useMemo(() => new Map(p.areas.map((a) => [a.id, a])), [p.areas]);
  const asgBy = useMemo(() => new Map(p.assignments.map((a) => [a.operator_id, a])), [p.assignments]);
  const prevAsgBy = useMemo(() => new Map(p.yesterdayAssignments.map((a) => [a.operator_id, a])), [p.yesterdayAssignments]);
  const sbBy = useMemo(() => new Map(p.standby.map((s) => [s.operator_id, s.standby_type])), [p.standby]);

  const sortedAndFiltered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const enriched = p.operators
      .filter((o) => {
        if (onlyStandby && !sbBy.has(o.id)) return false;
        if (!q) return true;
        return (
          o.full_name.toLowerCase().includes(q) ||
          (o.position ?? '').toLowerCase().includes(q) ||
          (o.default_station ?? '').toLowerCase().includes(q) ||
          (o.phone_number ?? '').toLowerCase().includes(q)
        );
      })
      .map((o, idx) => {
        const asg = asgBy.get(o.id);
        const shift = asg?.shift_type_id ? shiftBy.get(asg.shift_type_id) : undefined;
        const area = asg?.area_code_id ? areaBy.get(asg.area_code_id) : undefined;
        const prevAsg = prevAsgBy.get(o.id);
        const prevShift = prevAsg?.shift_type_id ? shiftBy.get(prevAsg.shift_type_id) : undefined;
        const prevArea = prevAsg?.area_code_id ? areaBy.get(prevAsg.area_code_id) : undefined;
        const standbyType = sbBy.get(o.id);
        const isRestDay = Boolean(area && (area.category === 'rest' || area.code.toUpperCase() === 'RD'));
        const isLeave = Boolean(area && area.category === 'leave' && area.code.toUpperCase() !== 'RD');
        const prevRestOrLeave = Boolean(
          prevArea && (prevArea.category === 'leave' || prevArea.category === 'rest' || prevArea.code.toUpperCase() === 'RD'),
        );
        const isOnDuty = Boolean(shift && !shift.is_off && !isLeave && !isRestDay);
        const isNow = isShiftActiveNow(isLeave || isRestDay ? undefined : shift, prevShift, prevRestOrLeave, nowMinutes);
        // Priority: 0 = Standby, 1 = On Duty Now, 2 = On Duty Today, 3 = Off / Leave / Unassigned
        const tier = standbyType ? 0 : isNow ? 1 : isOnDuty ? 2 : 3;
        return { op: o, idx, shift, area, standbyType, isLeave, isRestDay, isOnDuty, isNow, tier };
      });

    enriched.sort((a, b) => a.tier - b.tier || a.idx - b.idx);
    return enriched;
  }, [areaBy, asgBy, nowMinutes, onlyStandby, p.operators, prevAsgBy, sbBy, search, shiftBy]);

  const priorityList = useMemo(
    () => sortedAndFiltered.filter((x) => Boolean(x.standbyType)),
    [sortedAndFiltered],
  );

  const coverageCounts = useMemo(() => {
    let standby = 0;
    let onDutyNow = 0;
    let onDutyToday = 0;
    let offOrLeave = 0;
    for (const x of sortedAndFiltered) {
      if (x.standbyType) standby += 1;
      if (x.isNow) onDutyNow += 1;
      if (x.isOnDuty) onDutyToday += 1;
      else offOrLeave += 1;
    }
    return { standby, onDutyNow, onDutyToday, offOrLeave };
  }, [sortedAndFiltered]);

  return (
    <div className="callsheet-page">
      <div className="no-print card mobile-toolbar-compact callsheet-toolbar">
        <h1 className="page-title callsheet-title">
          Emergency Call Sheet
        </h1>
        <span className="callsheet-meta">
          {p.today} · as of {asOfTime} (Manila)
        </span>
        <input
          type="search"
          aria-label="Search operators"
          placeholder="Search name, station, phone…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="input callsheet-search"
        />
        <label className="callsheet-standby-toggle">
          <input type="checkbox" checked={onlyStandby} onChange={(e) => setOnlyStandby(e.target.checked)} />
          On-Call / Standby only ({p.standby.length})
        </label>
        {p.error && (
          <span role="alert" className="callsheet-error">
            {p.error}
          </span>
        )}
        <button
          className="btn callsheet-print-btn"
          onClick={() =>
            printDocument({
              title: buildPrintDocumentTitle(['BPWI_Call_Sheet', p.today]),
              preset: 'a4-landscape',
            })
          }
        >
          Print
        </button>
      </div>

      <details className="no-print card callsheet-glossary">
        <summary className="callsheet-glossary-summary">Code Glossary (PL, FD, WD, OC, DWP, ERP, RD)</summary>
        <div className="callsheet-glossary-list">
          <span><b>FD</b> = Field Operations (default station)</span>
          <span><b>PL</b> = Plant Operations</span>
          <span><b>WD</b> = Water Delivery</span>
          <span><b>OC</b> = General On-Call</span>
          <span><b>DWP</b> = Deep Well Pull-out Standby</span>
          <span><b>ERP</b> = Electro-Mechanical Repair Standby</span>
          <span><b>RD</b> = Rest Day</span>
        </div>
      </details>

      <EscalationContacts contacts={p.heads ?? []} />

      {/* Desktop / Tablet 2-Column Side-by-Side Layout (> 640px) */}
      <div className="call-sheet-table-wrap call-sheet-split">
        {/* Left Column: Standby Dispatch & Shift Coverage Summary */}
        <section className="card call-sheet-standby-sticky callsheet-standby-panel" aria-label="Emergency standby dispatch">
          <div className="callsheet-summary-box">
            <div className="callsheet-summary-heading">
              Today&apos;s Shift Summary
            </div>
            <div className="callsheet-summary-badges">
              <Badge tone="violet" size="sm">{coverageCounts.standby} Standby</Badge>
              <Badge tone="ok" size="sm">{coverageCounts.onDutyNow} On Duty Now</Badge>
              <Badge tone="info" size="sm">{coverageCounts.onDutyToday} Duty Today</Badge>
              <Badge tone="neutral" size="sm">{coverageCounts.offOrLeave} Off / Leave</Badge>
            </div>
          </div>

          <div className="callsheet-standby-header">
            <strong className="callsheet-standby-title">Emergency Standby</strong>
            <span className="callsheet-standby-count">
              {priorityList.length} on call
            </span>
          </div>
          {priorityList.length === 0 ? (
            <p className="callsheet-empty-copy">
              No standby operators assigned or matching the filter.
            </p>
          ) : (
            priorityList.map(({ op, shift, area, standbyType, isOnDuty, isNow }) => (
              <div
                key={op.id}
                className={`callsheet-standby-card${standbyType ? ' is-standby' : ''}`}
              >
                <div className="callsheet-card-top">
                  <div>
                    <div className="callsheet-op-name">{op.full_name}</div>
                    {op.position && <div className="callsheet-op-pos">{op.position}</div>}
                  </div>
                  <div className="callsheet-card-badges">
                    {standbyType && <Badge tone="violet" size="sm">{standbyType}</Badge>}
                    {isNow && shift && (
                      <span
                        className="callsheet-shift-chip"
                        style={{ background: shift.background_color, color: shift.text_color }}
                      >
                        NOW · {formatShiftCode(shift.code)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="callsheet-op-pos">
                  Station: <b>{area?.code ?? (isOnDuty ? DEFAULT_STATION_CODE : op.default_station ?? '—')}</b>
                </div>
                {op.phone_number && (
                  <div className="callsheet-phone-grid">
                    <a
                      href={`tel:${op.phone_number}`}
                      className="btn btn-primary callsheet-call-btn"
                    >
                      Call {op.phone_number}
                    </a>
                    <a href={`sms:${op.phone_number}`} className="btn callsheet-sms-btn">
                      SMS
                    </a>
                  </div>
                )}
              </div>
            ))
          )}
        </section>

        {/* Right Column: Full Roster Table */}
        <div className="card call-sheet-table-card">
          <table className="data-table data-table-sticky callsheet-table">
          <thead>
            <tr>
              <th className="callsheet-th-idx">#</th>
              <th>Operator</th>
              <th>Status</th>
              <th>Station / Area</th>
              <th>Phone</th>
            </tr>
          </thead>
          <tbody>
            {sortedAndFiltered.length === 0 ? (
              <tr>
                <td colSpan={5} className="callsheet-td-empty">
                  No operators match the current filter.
                </td>
              </tr>
            ) : (
              sortedAndFiltered.map(({ op, shift, area, standbyType, isLeave, isRestDay, isOnDuty, isNow }, i) => (
                <tr key={op.id} className={`callsheet-row${standbyType ? ' is-standby' : ''}`}>
                  <td className="tabular-nums callsheet-td-idx">
                    {i + 1}
                  </td>
                  <td>
                    <div className="callsheet-row-name">{op.full_name}</div>
                    {op.position && <div className="callsheet-op-pos">{op.position}</div>}
                  </td>
                  <td>
                    <div className="callsheet-status-row">
                      {standbyType && <Badge tone="violet" size="sm">STANDBY · {standbyType}</Badge>}
                      {isLeave ? (
                        <Badge tone="danger" size="sm">LEAVE · {area?.code}</Badge>
                      ) : isRestDay ? (
                        <Badge tone="neutral" size="sm">REST DAY · {area?.code}</Badge>
                      ) : isOnDuty && shift ? (
                        <span
                          className="callsheet-shift-chip-lg"
                          style={{ background: shift.background_color, color: shift.text_color }}
                        >
                          {isNow ? 'ON DUTY NOW' : 'ON DUTY'} · {formatShiftCode(shift.code)}
                        </span>
                      ) : shift?.is_off ? (
                        <Badge tone="neutral" size="sm">OFF</Badge>
                      ) : (
                        <span className="callsheet-unassigned">Unassigned</span>
                      )}
                    </div>
                  </td>
                  <td className="callsheet-td-station">
                    {area?.code ?? (isOnDuty ? DEFAULT_STATION_CODE : op.default_station ?? '—')}
                  </td>
                  <td>
                    {op.phone_number ? (
                      <div className="callsheet-phone-actions">
                        <a
                          href={`tel:${op.phone_number}`}
                          className="btn btn-primary callsheet-call-btn"
                        >
                          Call {op.phone_number}
                        </a>
                        <a
                          href={`sms:${op.phone_number}`}
                          className="btn callsheet-sms-btn"
                        >
                          SMS
                        </a>
                      </div>
                    ) : (
                      <span className="callsheet-no-phone">No phone</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>

      {/* Mobile Coverage Summary (<= 640px) */}
      <div className="call-sheet-mobile-summary no-print">
        <Badge tone="violet" size="sm">{coverageCounts.standby} Standby</Badge>
        <Badge tone="ok" size="sm">{coverageCounts.onDutyNow} On Duty Now</Badge>
        <Badge tone="info" size="sm">{coverageCounts.onDutyToday} On Duty Today</Badge>
        <Badge tone="neutral" size="sm">{coverageCounts.offOrLeave} Off / Leave</Badge>
      </div>

      {/* Mobile Card List (<= 640px) */}
      <div className="call-sheet-cards">
        {sortedAndFiltered.length === 0 ? (
          <div className="card callsheet-mobile-empty">
            No operators match the current filter.
          </div>
        ) : (
          sortedAndFiltered.map(({ op, shift, area, standbyType, isLeave, isRestDay, isOnDuty }) => (
            <div
              key={op.id}
              className={`card callsheet-mobile-card${standbyType ? ' is-standby' : ''}`}
            >
              <div className="callsheet-card-top">
                <div>
                  <div className="callsheet-op-name-lg">{op.full_name}</div>
                  {op.position && <div className="callsheet-op-pos">{op.position}</div>}
                </div>
                {standbyType && <Badge tone="violet" size="sm">STANDBY · {standbyType}</Badge>}
              </div>

              <div className="callsheet-mobile-meta">
                <span>
                  Status:{' '}
                  <b>
                    {isLeave
                      ? `LEAVE (${area?.code})`
                      : isRestDay
                        ? `REST DAY (${area?.code})`
                        : isOnDuty && shift
                          ? `ON DUTY (${formatShiftCode(shift.code)})`
                          : shift?.is_off
                            ? 'OFF'
                            : 'Unassigned'}
                  </b>
                </span>
                <span>·</span>
                <span>
                  Station: <b>{area?.code ?? (isOnDuty ? DEFAULT_STATION_CODE : op.default_station ?? '—')}</b>
                </span>
              </div>

              {op.phone_number ? (
                <div className="callsheet-phone-grid-mobile">
                  <a
                    href={`tel:${op.phone_number}`}
                    className="btn btn-primary callsheet-call-btn-lg"
                  >
                    Call · {op.phone_number}
                  </a>
                  <a
                    href={`sms:${op.phone_number}`}
                    className="btn callsheet-sms-btn-lg"
                  >
                    SMS
                  </a>
                </div>
              ) : (
                <div className="callsheet-no-phone-sm">No phone number on file</div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
