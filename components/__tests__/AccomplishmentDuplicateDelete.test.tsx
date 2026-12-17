import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AccomplishmentInboxPanel from '@/components/reports/AccomplishmentInboxPanel';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';

vi.mock('@/components/AccomplishmentFormSheet', () => ({ default: () => <div>form sheet</div> }));

function report(over: Partial<AccomplishmentReportRow>): AccomplishmentReportRow {
  return {
    id: 'r1', organization_id: 'o', report_date: '2026-12-01', shift_type_id: 's1', operator_id: 'op1',
    submitted_by: 'u1', assigned_head_id: null, prepared_by_name: 'Juan Dela Cruz', prepared_by_title: '',
    status: 'draft', entries: [], created_at: '2026-12-01T01:00:00Z', updated_at: '2026-12-01T01:00:00Z',
    ...over,
  } as unknown as AccomplishmentReportRow;
}

const keep = report({ id: 'keep', status: 'submitted', entries: [{}, {}] as never });
const extra = report({ id: 'extra', status: 'draft' });

function renderPanel(selected: AccomplishmentReportRow, opts: { canDelete: boolean; onDelete?: () => void }) {
  render(
    <AccomplishmentInboxPanel
      inboxScope="org" onChangeScope={() => {}} inboxFilter="all" onChangeFilter={() => {}} pendingCount={0}
      inboxReports={[keep, extra]} selectedInboxReport={selected} headById={new Map()} headRemarksInput=""
      onChangeHeadRemarks={() => {}} canReviewRole canSubmitReport={false} busy={false}
      onSelectReport={() => {}} onReviewReport={() => {}} onSwitchTab={() => {}}
      allReports={[keep, extra]} canDeleteDuplicate={opts.canDelete} onDeleteDuplicate={opts.onDelete}
    />,
  );
}

afterEach(cleanup);

describe('duplicate accomplishment report in the inbox', () => {
  it('tags both copies and lets an admin delete the extra one', () => {
    const onDelete = vi.fn();
    renderPanel(extra, { canDelete: true, onDelete });
    expect(screen.getAllByText('Duplicate')).toHaveLength(2);
    expect(screen.getByText(/This is the extra copy/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete this duplicate' }));
    expect(onDelete).toHaveBeenCalledWith(extra);
  });

  it('tells a non-admin that only an admin can delete it', () => {
    renderPanel(extra, { canDelete: false });
    expect(screen.queryByRole('button', { name: 'Delete this duplicate' })).toBeNull();
    expect(screen.getByText('Only an admin can delete it.')).toBeTruthy();
  });

  it('says the kept copy is the one to keep', () => {
    renderPanel(keep, { canDelete: true, onDelete: () => {} });
    expect(screen.getByText(/looks like the copy to keep/)).toBeTruthy();
  });
});
