'use client';

import { useMemo, useState } from 'react';
import { formatDateOnly } from '@/lib/date';
import { deleteHoliday, upsertHoliday, upsertHolidayBatch } from '@/lib/browser/setup-api';
import { AlertBanner, Badge, type BadgeTone } from '@/components/ui';

export type HolidayRow = {
  id: string;
  holiday_date: string;
  name: string;
  holiday_type: 'regular' | 'special_non_working' | 'company';
};

const TYPE_META: Record<HolidayRow['holiday_type'], { label: string; tone: BadgeTone }> = {
  regular: { label: 'Regular Holiday', tone: 'danger' },
  special_non_working: { label: 'Special Non-Working', tone: 'warn' },
  company: { label: 'Company / Local', tone: 'info' },
};

function lastMondayOfAugust(year: number) {
  const d = new Date(Date.UTC(year, 7, 31));
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function buildPhHolidays(year: number): Array<{ holiday_date: string; name: string; holiday_type: HolidayRow['holiday_type'] }> {
  return [
    { holiday_date: `${year}-01-01`, name: "New Year's Day", holiday_type: 'regular' },
    { holiday_date: `${year}-04-09`, name: 'Araw ng Kagitingan', holiday_type: 'regular' },
    { holiday_date: `${year}-05-01`, name: 'Labor Day', holiday_type: 'regular' },
    { holiday_date: `${year}-06-12`, name: 'Independence Day', holiday_type: 'regular' },
    { holiday_date: `${year}-08-21`, name: 'Ninoy Aquino Day', holiday_type: 'special_non_working' },
    { holiday_date: lastMondayOfAugust(year), name: 'National Heroes Day', holiday_type: 'regular' },
    { holiday_date: `${year}-11-01`, name: "All Saints' Day", holiday_type: 'special_non_working' },
    { holiday_date: `${year}-11-30`, name: 'Bonifacio Day', holiday_type: 'regular' },
    { holiday_date: `${year}-12-08`, name: 'Feast of the Immaculate Conception', holiday_type: 'special_non_working' },
    { holiday_date: `${year}-12-25`, name: 'Christmas Day', holiday_type: 'regular' },
    { holiday_date: `${year}-12-30`, name: 'Rizal Day', holiday_type: 'regular' },
    { holiday_date: `${year}-12-31`, name: 'Last Day of the Year', holiday_type: 'special_non_working' },
  ];
}

export default function HolidaysManager(p: {
  initialHolidays: HolidayRow[];
  orgId: string;
  isAdmin: boolean;
  error?: string;
}) {
  const currentYear = new Date().getFullYear();
  const [holidays, setHolidays] = useState<HolidayRow[]>(p.initialHolidays);
  const [yearFilter, setYearFilter] = useState<string>(String(currentYear));
  const [newDate, setNewDate] = useState(`${currentYear}-01-01`);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<HolidayRow['holiday_type']>('regular');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(p.error ?? '');

  const visible = useMemo(() => {
    const list = yearFilter === 'all' ? holidays : holidays.filter((h) => h.holiday_date.startsWith(yearFilter));
    return [...list].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date));
  }, [holidays, yearFilter]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newDate || !newName.trim()) return;
    setBusy(true);
    setMsg('');
    const { data, error } = await upsertHoliday<HolidayRow>({
      organization_id: p.orgId,
      holiday_date: newDate,
      name: newName.trim(),
      holiday_type: newType,
    });

    setBusy(false);
    if (error || !data) {
      setMsg(error ?? 'Could not save holiday.');
      return;
    }
    setHolidays((prev) => [...prev.filter((x) => x.holiday_date !== data.holiday_date), data]);
    setNewName('');
    setMsg(`✓ Saved holiday: ${data.name} (${data.holiday_date})`);
  }

  async function handleLoadPreset() {
    const y = Number(yearFilter) || currentYear;
    setBusy(true);
    setMsg('');
    const rows = buildPhHolidays(y).map((h) => ({ ...h, organization_id: p.orgId }));
    const { data: inserted, error } = await upsertHolidayBatch<HolidayRow>(rows);

    setBusy(false);
    if (error) {
      setMsg(error);
      return;
    }
    setHolidays((prev) => {
      const byDate = new Map(prev.map((h) => [h.holiday_date, h]));
      inserted.forEach((h) => byDate.set(h.holiday_date, h));
      return Array.from(byDate.values());
    });
    setMsg(`✓ Loaded ${inserted.length} Philippine fixed holidays for ${y}. Add movable holidays (Holy Week, Eid) manually.`);
  }

  async function handleDelete(id: string) {
    setBusy(true);
    setMsg('');
    const { error } = await deleteHoliday(id);
    setBusy(false);
    if (error) {
      setMsg(error);
      return;
    }
    setHolidays((prev) => prev.filter((x) => x.id !== id));
  }

  return (
    <div className="u-display-grid-gap-12px">
      <div className="card u-62f5963">
        <div className="u-7d76e46">
          <div>
            <strong className="u-font-size-15px">Organization Holiday Calendar</strong>
            <div className="u-567f4b5">
              Holidays highlight on the Roster &amp; PM Planner and automatically track Holiday Shifts Worked in Reports without overwriting 24/7 plant shifts.
            </div>
          </div>
          <div className="u-e773c31">
            <select
              className="input u-width-auto"
              aria-label="Filter holidays by year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
            >
              <option value={String(currentYear - 1)}>{currentYear - 1}</option>
              <option value={String(currentYear)}>{currentYear}</option>
              <option value={String(currentYear + 1)}>{currentYear + 1}</option>
              <option value="all">All Years</option>
            </select>
            {p.isAdmin && yearFilter !== 'all' && (
              <button type="button" className="btn" disabled={busy} onClick={handleLoadPreset}>
                Load PH Holidays ({yearFilter})
              </button>
            )}
          </div>
        </div>

        {p.isAdmin && (
          <form onSubmit={handleAdd} className="x-ec090f">
            <label className="x-40b648">
              Date
              <input className="input" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
            </label>
            <label className="x-233a3e">
              Holiday Name
              <input className="input" placeholder="e.g. Maundy Thursday, Iloilo Charter Day" value={newName} onChange={(e) => setNewName(e.target.value)} required />
            </label>
            <label className="x-d2fb4d">
              Type
              <select className="input" value={newType} onChange={(e) => setNewType(e.target.value as HolidayRow['holiday_type'])}>
                <option value="regular">Regular Holiday</option>
                <option value="special_non_working">Special Non-Working</option>
                <option value="company">Company / Local</option>
              </select>
            </label>
            <button type="submit" className="btn btn-add" disabled={busy}>
              {busy ? 'Saving…' : '+ Add / Update Holiday'}
            </button>
          </form>
        )}

        {msg && <AlertBanner tone={msg.startsWith('✓') ? 'ok' : 'danger'}>{msg}</AlertBanner>}
      </div>

      <div className="card responsive-table-wrap scroll-x">
        <table className="data-table data-table-sticky">
          <thead>
            <tr className="u-text-align-left">
              <th className="x-cb8db6">Date</th>
              <th className="u-padding-7px-10px">Holiday Name</th>
              <th className="u-padding-7px-10px">Classification</th>
              {p.isAdmin && <th className="u-e0085ff">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={p.isAdmin ? 4 : 3} className="u-326984a">
                  No holidays configured for this selection.
                </td>
              </tr>
            ) : (
              visible.map((h) => {
                const tm = TYPE_META[h.holiday_type] ?? TYPE_META.regular;
                return (
                  <tr key={h.id}>
                    <td className="tabular-nums x-8e6205">
                      {h.holiday_date} <span className="x-55b8d3">({formatDateOnly(h.holiday_date)})</span>
                    </td>
                    <td className="x-2f41bf">{h.name}</td>
                    <td className="u-padding-7px-10px">
                      <Badge tone={tm.tone} size="sm">{tm.label}</Badge>
                    </td>
                    {p.isAdmin && (
                      <td className="u-e0085ff">
                        <button
                          type="button"
                          className="btn x-939110"
                          disabled={busy}
                          onClick={() => void handleDelete(h.id)}
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="responsive-cards">
        {visible.length === 0 ? (
          <div className="card u-f5360f4">
            No holidays configured for this selection.
          </div>
        ) : (
          visible.map((h) => {
            const tm = TYPE_META[h.holiday_type] ?? TYPE_META.regular;
            return (
              <div key={`m-${h.id}`} className="card u-18487b8">
                <div className="x-a29de4">
                  <div className="u-min-width-0">
                    <div className="tabular-nums u-c289188">
                      {h.holiday_date} ({formatDateOnly(h.holiday_date)})
                    </div>
                    <div className="x-7612e0">{h.name}</div>
                  </div>
                  <Badge tone={tm.tone} size="sm">{tm.label}</Badge>
                </div>
                {p.isAdmin && (
                  <div className="u-b95a4ce">
                    <button
                      type="button"
                      className="btn u-color-var-danger"
                      disabled={busy}
                      onClick={() => void handleDelete(h.id)}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
