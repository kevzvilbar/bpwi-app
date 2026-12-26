import { render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import KpiOperatorScorecard from '@/components/kpi/KpiOperatorScorecard';

const row = (id: string, tat: number | null, onTime: number | null) => ({
  op: { id, full_name: `Operator ${id}`, position: 'Water Supply Specialist' },
  dutyDays: 26,
  dutyHours: 208,
  actCount: 46,
  totalOutput: 61,
  verifiedActs: 37,
  donePms: 15,
  assignedPms: 15,
  pmCompliance: 100,
  plannedDonePms: 15,
  substituteDonePms: 0,
  missedAssignedPms: 0,
  compliance: {
    loggedDays: 0, submittedDays: 0, checkedDays: 0, pendingReviewDays: 0, returnedDays: 0,
    draftDays: 0, missingOverdueDays: 0, compliancePct: null, latestPendingReportId: null,
    latestReturnedReportId: null, latestCheckedReportId: null,
  },
  doneJos: tat === null ? 0 : 1,
  assignedJos: tat === null ? 0 : 1,
  avgTatHours: tat,
  onTimePct: onTime,
});

describe('KpiOperatorScorecard mobile cards', () => {
  it('uses short labels and omits the turnaround metric until a job order has been closed', () => {
    const { container } = render(
      <KpiOperatorScorecard periodDays={30} operatorRows={[row('a', null, null), row('b', 12, 90)]} />,
    );
    const cards = container.querySelectorAll<HTMLElement>('.kpi-leader-card');
    expect(cards).toHaveLength(2);

    const first = within(cards[0]);
    expect(first.getByText('Duty')).toBeInTheDocument();
    expect(first.getByText('PM done')).toBeInTheDocument();
    expect(first.getByText('Job orders')).toBeInTheDocument();
    expect(first.queryByText('0/0')).not.toBeInTheDocument();
    expect(first.queryByText(/^Avg /)).not.toBeInTheDocument();

    const second = within(cards[1]);
    expect(second.getByText('Avg 12h')).toBeInTheDocument();
    expect(second.getByText('90% of job orders on time')).toBeInTheDocument();
    expect(first.getByLabelText('Rank 1')).toBeInTheDocument();
    expect(second.getByLabelText('Rank 1')).toBeInTheDocument();
  });

  it('keeps substitute work and review actions visible without an assigned PM', () => {
    const base = row('a', null, null);
    const { container } = render(
      <KpiOperatorScorecard periodDays={7} operatorRows={[{
        ...base, assignedPms: 0, donePms: 1, plannedDonePms: 0, substituteDonePms: 1, pmCompliance: null,
        compliance: {
          ...base.compliance, loggedDays: 3, submittedDays: 2, compliancePct: 67,
          pendingReviewDays: 2, latestPendingReportId: 'pending',
          returnedDays: 1, latestReturnedReportId: 'returned',
        },
      }]} />,
    );
    const card = within(container.querySelector<HTMLElement>('.kpi-leader-card')!);
    expect(card.getByText('1 PM as substitute')).toBeInTheDocument();
    expect(card.queryByText('1/0')).not.toBeInTheDocument();
    expect(card.getByRole('link', { name: '1 returned' })).toHaveAttribute('href', '/reports?tab=inbox&report=returned');
    expect(card.getByRole('link', { name: '2 awaiting review' })).toHaveAttribute('href', '/reports?tab=inbox&report=pending');
  });
});
