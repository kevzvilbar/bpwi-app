import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import AccomplishmentInboxPanel from '@/components/reports/AccomplishmentInboxPanel';
import MyShiftReportPanel from '@/components/reports/MyShiftReportPanel';
import AccomplishmentEntryEditor from '@/components/AccomplishmentEntryEditor';
import { guardReportLogs, useLinkedLogs, useRefreshEntriesFromLogs } from '@/components/reports/useLinkedLogs';
import { activityToAccomplishmentEntry, type AccomplishmentEntry, type AccomplishmentReportRow } from '@/lib/accomplishment-form';
import type { DailyActivityRow } from '@/lib/activity-types';
import { useState, type ComponentProps } from 'react';

const getClient = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/client', () => ({ supabaseBrowser: getClient }));
vi.mock('@/components/AccomplishmentFormSheet', () => ({ default: () => <div>form sheet</div> }));

const ID_A = '11111111-1111-4111-8111-111111111111';
const ID_B = '22222222-2222-4222-8222-222222222222';

function entry(id: string, over: Partial<AccomplishmentEntry> = {}): AccomplishmentEntry {
  return {
    id: `r-${id}`, source_activity_id: id, column_id: null, others_specify: 'W.M', location_project: 'Pavia Plant',
    location_ph: '', location_blk: '', location_lot: '', time_started: '', time_finished: '', remarks: 'x', ...over,
  };
}

function logRow(id: string, status: string, over: Record<string, unknown> = {}) {
  return {
    id, status, activity_type: 'genset_monitoring', activity_date: '2026-12-17', site_or_well: 'Pavia Plant',
    block_lot: null, started_at: '2026-12-17T01:00:00Z', completed_at: '2026-12-17T01:30:00Z', notes: 'ok',
    details: {}, area_code_id: null, is_sample: false, ...over,
  };
}

/** daily_activities select().eq().in() resolves with `rows` (or an error). */
function fakeSb(rows: unknown[] | null) {
  const select = vi.fn(() => ({
    eq: () => ({ in: async () => (rows ? { data: rows, error: null } : { data: null, error: { message: 'boom' } }) }),
  }));
  getClient.mockReturnValue({ from: () => ({ select }) });
  return { select };
}

afterEach(cleanup);

describe('guardReportLogs', () => {
  it('uses the current browser session on every report check', async () => {
    const first = fakeSb([logRow(ID_A, 'verified')]);
    expect(await guardReportLogs('org', [entry(ID_A)], 'approve')).toBeNull();
    const next = fakeSb([logRow(ID_A, 'flagged')]);
    expect(await guardReportLogs('org', [entry(ID_A)], 'approve')).toMatch(/flagged/i);
    expect(first.select).toHaveBeenCalledTimes(1);
    expect(next.select).toHaveBeenCalledTimes(1);
  });

  it('stops a send while a log is flagged, and names it', async () => {
    fakeSb([logRow(ID_A, 'flagged'), logRow(ID_B, 'verified')]);
    const why = await guardReportLogs('org', [entry(ID_A), entry(ID_B)], 'submit');
    expect(why).toMatch(/Correct the 1 flagged log before sending: genset monitoring on 2026-12-17 \(flagged\)/);
  });

  it('lets a send through when logs are only awaiting review, but stops the approval', async () => {
    fakeSb([logRow(ID_A, 'submitted')]);
    expect(await guardReportLogs('org', [entry(ID_A)], 'submit')).toBeNull();
    expect(await guardReportLogs('org', [entry(ID_A)], 'approve')).toMatch(/1 log is not verified yet/);
  });

  it('does not query at all for a report with no linked logs, and ignores sample logs', async () => {
    const none = fakeSb([]);
    expect(await guardReportLogs('org', [entry('pavia-meter-1')], 'approve')).toBeNull();
    expect(none.select).not.toHaveBeenCalled();
    fakeSb([logRow(ID_A, 'flagged', { is_sample: true })]);
    expect(await guardReportLogs('org', [entry(ID_A)], 'submit')).toBeNull();
  });

  it('does not block when the lookup fails (the database still refuses the save)', async () => {
    fakeSb(null);
    expect(await guardReportLogs('org', [entry(ID_A)], 'approve')).toBeNull();
  });
});

describe('useLinkedLogs', () => {
  it('exposes row states and the reasons for the disabled buttons', async () => {
    fakeSb([logRow(ID_A, 'flagged'), logRow(ID_B, 'submitted')]);
    const entries = [entry(ID_A), entry(ID_B)];
    const { result } = renderHook(() => useLinkedLogs('org', entries));
    await waitFor(() => expect(result.current.states.size).toBe(2));
    expect(result.current.states.get(`r-${ID_A}`)).toBe('flagged');
    expect(result.current.states.get(`r-${ID_B}`)).toBe('awaiting');
    expect(result.current.sendBlockReason).toMatch(/1 flagged log/);
    expect(result.current.approveBlockReason).toMatch(/2 logs are not verified yet/);
  });
});

describe('useRefreshEntriesFromLogs', () => {
  function setup(opts: { editable: boolean; remarks?: string }) {
    const old = activityToAccomplishmentEntry(logRow(ID_A, 'submitted', { notes: 'wrong' }) as unknown as DailyActivityRow);
    const start = [opts.remarks ? { ...old, remarks: opts.remarks } : old];
    const onNotice = vi.fn();
    fakeSb([logRow(ID_A, 'submitted', { notes: 'right' })]);
    const hook = renderHook(() => {
      const [entries, setEntries] = useState<AccomplishmentEntry[]>(start);
      useRefreshEntriesFromLogs({
        orgId: 'org', reportId: 'rep1', editable: opts.editable, entries, areaCodeById: new Map(), setEntries, onNotice,
      });
      return entries;
    });
    return { hook, onNotice };
  }

  it('updates an untouched row of a returned report from the corrected log, and says so', async () => {
    const { hook, onNotice } = setup({ editable: true });
    await waitFor(() => expect(hook.result.current[0].remarks).toMatch(/right/));
    expect(hook.result.current[0].remarks).not.toMatch(/wrong/);
    expect(onNotice).toHaveBeenCalledWith('Updated 1 row from corrected logs.');
  });

  it('keeps a row the operator edited, and tells them how to take the log version', async () => {
    const { hook, onNotice } = setup({ editable: true, remarks: 'my own wording' });
    await waitFor(() => expect(onNotice).toHaveBeenCalled());
    expect(hook.result.current[0].remarks).toBe('my own wording');
    expect(onNotice.mock.calls[0][0]).toMatch(/kept because you edited it.*Load Logged Activities/);
  });

  it('does nothing for a report that is already sent or approved', async () => {
    const { hook, onNotice } = setup({ editable: false });
    await new Promise((r) => setTimeout(r, 20));
    expect(hook.result.current[0].remarks).toMatch(/wrong/);
    expect(onNotice).not.toHaveBeenCalled();
  });
});

describe('row chips and disabled buttons', () => {
  it('shows each row\'s log review state', () => {
    render(
      <AccomplishmentEntryEditor
        entries={[entry(ID_A), entry(ID_B), entry('pavia-meter-1')]}
        isLocked={false}
        onUpdate={() => {}}
        onRemove={() => {}}
        logStates={new Map([[`r-${ID_A}`, 'flagged'], [`r-${ID_B}`, 'verified']])}
      />,
    );
    expect(screen.getAllByText('Flagged').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Verified').length).toBeGreaterThan(0);
    expect(screen.queryByText('Awaiting review')).toBeNull();
  });

  it('disables Check & Approve with the reason, but never Return for Revision', () => {
    const report = {
      id: 'r1', organization_id: 'o', report_date: '2026-12-17', shift_type_id: null, operator_id: 'op1', submitted_by: 'u1',
      assigned_head_id: null, prepared_by_name: 'Juan', prepared_by_title: '', status: 'submitted', entries: [],
      created_at: '2026-12-17T01:00:00Z', updated_at: '2026-12-17T01:00:00Z',
    } as unknown as AccomplishmentReportRow;
    const base = {
      inboxScope: 'org' as const, onChangeScope: () => {}, inboxFilter: 'all' as const, onChangeFilter: () => {}, pendingCount: 1,
      inboxReports: [report], selectedInboxReport: report, headById: new Map(), headRemarksInput: '',
      onChangeHeadRemarks: () => {}, canReviewRole: true, canSubmitReport: false, busy: false,
      onSelectReport: () => {}, onReviewReport: () => {}, onSwitchTab: () => {}, allReports: [report],
    };
    const { rerender } = render(<AccomplishmentInboxPanel {...base} approveBlockReason="2 logs are not verified yet: genset monitoring on 2026-12-17 (flagged)." />);
    expect((screen.getByRole('button', { name: 'Check & Approve' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Return for Revision' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole('alert').textContent).toMatch(/Can.t approve yet\..*2 logs are not verified yet/);
    rerender(<AccomplishmentInboxPanel {...base} approveBlockReason={null} />);
    expect((screen.getByRole('button', { name: 'Check & Approve' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('disables the operator\'s Send button with the reason while a log is flagged', () => {
    const props = {
      today: '2026-12-17', reportDate: '2026-12-17', shiftTypeId: '', activeShift: null,
      activeWindow: { mode: 'calendar_day', isOvernight: false, endDate: '2026-12-17' },
      autoShiftHint: null, shifts: [], heads: [], headById: new Map(), assignedHeadId: 'h1', preparedName: 'Juan',
      preparedTitle: 'Operator', preparedSig: null, entries: [entry(ID_A)], editingId: 'r1', activeReportForMy: null,
      isLocked: false, busy: false, showPreview: false, sampleOnlyReport: false, canLogSample: false, isSample: false,
      onChangeDate: () => {}, onChangeShift: () => {}, onChangeAssignedHead: () => {}, onChangePreparedName: () => {},
      onChangePreparedTitle: () => {}, onOpenSignatureModal: () => {}, onClearPreparedSig: () => {}, onToggleSample: () => {},
      onPullActivities: () => {}, onAddEntry: () => {}, onUpdateEntry: () => {}, onRemoveEntry: () => {},
      onTogglePreview: () => {}, onSaveReport: vi.fn(),
    };
    const reason = 'Correct the 1 flagged log before sending: genset monitoring on 2026-12-17 (flagged).';
    const { rerender } = render(<MyShiftReportPanel {...(props as unknown as ComponentProps<typeof MyShiftReportPanel>)} sendBlockReason={reason} />);
    const send = screen.getByRole('button', { name: /Send to Assigned Head/ }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(send.title).toBe(reason);
    expect(screen.getByRole('alert').textContent).toMatch(/Can.t send yet\./);
    expect((screen.getByRole('button', { name: 'Save Draft' }) as HTMLButtonElement).disabled).toBe(false);
    rerender(<MyShiftReportPanel {...(props as unknown as ComponentProps<typeof MyShiftReportPanel>)} sendBlockReason={null} />);
    expect((screen.getByRole('button', { name: /Send to Assigned Head/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
