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
  doneJos: 0,
  assignedJos: 0,
  avgTatHours: tat,
  onTimePct: onTime,
});

describe('KpiOperatorScorecard mobile cards', () => {
  it('uses short labels and omits the turnaround metric until a job order has been closed', () => {
    const { container } = render(
      <KpiOperatorScorecard periodDays={30} operatorRows={[row('a', null, null), row('b', 12, 90)] as never} />,
    );
    const cards = container.querySelectorAll<HTMLElement>('.kpi-leader-card');
    expect(cards).toHaveLength(2);

    const first = within(cards[0]);
    expect(first.getByText('Duty')).toBeInTheDocument();
    expect(first.getByText('PM done')).toBeInTheDocument();
    expect(first.getByText('Job orders')).toBeInTheDocument();
    expect(first.queryByText('JO TAT')).not.toBeInTheDocument();

    const second = within(cards[1]);
    expect(second.getByText('JO TAT')).toBeInTheDocument();
    expect(second.getByText('12h')).toBeInTheDocument();
  });
});
