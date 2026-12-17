import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AccomplishmentInboxList from '@/components/reports/AccomplishmentInboxList';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';

function row(over: Partial<AccomplishmentReportRow> & { id: string }): AccomplishmentReportRow {
  return {
    organization_id: 'org', report_date: '2026-12-16', shift_type_id: 'sh1', operator_id: 'op1', submitted_by: 'u1',
    assigned_head_id: 'h1', prepared_by_name: 'Franz Justin Grajo', prepared_by_title: '', checked_by_name: null,
    checked_by_title: null, status: 'submitted', entries: [], summary_notes: null, head_remarks: null, submitted_at: null,
    checked_by: null, checked_at: null, created_at: '2026-12-16T00:00:00Z', updated_at: '2026-12-16T00:00:00Z', ...over,
  } as AccomplishmentReportRow;
}

const shifts = new Map([['sh1', { id: 'sh1', code: '4-12' }]]) as never;
const heads = new Map([['h1', { full_name: 'Kevin Vilbar', job_title: null }]]);

function setup(canDelete: boolean) {
  const onDeleteDuplicate = vi.fn();
  const onDeleteDuplicates = vi.fn();
  const reports = [
    row({ id: 'keep', status: 'checked', entries: [{}] as never }),
    row({ id: 'twin', status: 'submitted' }),
    row({ id: 'legacy', report_date: '2026-12-09', shift_type_id: null, prepared_by_name: 'Jose Marie Alipala Jr', submitted_by: 'u2', operator_id: 'op2' }),
  ];
  render(
    <AccomplishmentInboxList reports={reports} allReports={reports} selectedId="keep" headById={heads} shiftsById={shifts}
      canDelete={canDelete} onSelect={vi.fn()} onDeleteDuplicate={onDeleteDuplicate} onDeleteDuplicates={onDeleteDuplicates} />,
  );
  return { onDeleteDuplicate, onDeleteDuplicates };
}

afterEach(cleanup);

describe('AccomplishmentInboxList', () => {
  it('groups by date, labels missing shifts and marks which copy to keep', () => {
    setup(true);
    expect(screen.getByRole('region', { name: /Dec 16, 2026/ })).toBeInTheDocument();
    expect(screen.getByText('No shift')).toBeInTheDocument();
    expect(screen.getAllByText('Duplicate')).toHaveLength(2);
    expect(screen.getByText('Keep')).toBeInTheDocument();
    expect(screen.getByText('Extra')).toBeInTheDocument();
  });

  it('lets admins delete one extra copy or clear all extras, and never offers delete on non-duplicates', async () => {
    const user = userEvent.setup();
    const { onDeleteDuplicate, onDeleteDuplicates } = setup(true);
    await user.click(screen.getByRole('button', { name: /Remove 1 duplicate/ }));
    expect(onDeleteDuplicates.mock.calls[0][0].map((r: AccomplishmentReportRow) => r.id)).toEqual(['twin']);
    const extraCard = screen.getByText('Extra').closest('.acc-card') as HTMLElement;
    await user.click(within(extraCard).getByRole('button', { name: /Delete duplicate/ }));
    expect(onDeleteDuplicate.mock.calls[0][0].id).toBe('twin');
    expect(screen.getAllByRole('button', { name: /Delete duplicate/ })).toHaveLength(2);
  });

  it('hides every delete control from non-admins', () => {
    setup(false);
    expect(screen.queryByRole('button', { name: /Delete duplicate/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Remove \d+ duplicate/ })).not.toBeInTheDocument();
  });
});
