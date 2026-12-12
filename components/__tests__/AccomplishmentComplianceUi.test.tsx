import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DailyAccomplishmentChecks from '@/components/activities/DailyAccomplishmentChecks';
import KpiAccomplishmentMatrix from '@/components/kpi/KpiAccomplishmentMatrix';
import KpiOperatorScorecard from '@/components/kpi/KpiOperatorScorecard';
import type {
  DailyAccomplishmentCheckItem,
  DailyComplianceSummary,
  KpiAccomplishmentMatrix as MatrixData,
} from '@/lib/accomplishment-compliance';

const sendNudgeMock = vi.fn();

vi.mock('@/lib/notifications-api', () => ({
  sendAccomplishmentNudge: (...args: unknown[]) => sendNudgeMock(...args),
}));

const REPORT_PENDING_ID = '11111111-1111-4111-8111-111111111111';
const REPORT_RETURNED_ID = '22222222-2222-4222-8222-222222222222';
const REPORT_CHECKED_ID = '33333333-3333-4333-8333-333333333333';

const SAMPLE_ITEMS: DailyAccomplishmentCheckItem[] = [
  {
    key: 'op:op-1',
    operatorId: 'op-1',
    userId: 'usr-1',
    name: 'Juan Dela Cruz',
    position: 'Plant Operator',
    date: '2026-12-10',
    shiftId: 'sh-day',
    shiftCode: 'D1',
    logCount: 4,
    status: 'returned',
    reportId: REPORT_RETURNED_ID,
    reportHref: `/reports?tab=inbox&report=${REPORT_RETURNED_ID}`,
    headRemarks: 'Add afternoon chlorine residual readings',
    submittedAt: '2026-12-10T07:10:00Z',
    checkedAt: null,
    canNudge: true,
  },
  {
    key: 'op:op-2',
    operatorId: 'op-2',
    userId: 'usr-2',
    name: 'Maria Santos',
    position: 'Field Tech',
    date: '2026-12-10',
    shiftId: 'sh-day',
    shiftCode: 'D1',
    logCount: 2,
    status: 'missing_overdue',
    reportId: null,
    reportHref: null,
    headRemarks: null,
    submittedAt: null,
    checkedAt: null,
    canNudge: true,
  },
  {
    key: 'op:op-3',
    operatorId: 'op-3',
    userId: 'usr-3',
    name: 'Pedro Reyes',
    position: 'Plant Operator',
    date: '2026-12-10',
    shiftId: 'sh-day',
    shiftCode: 'D1',
    logCount: 3,
    status: 'submitted',
    reportId: REPORT_PENDING_ID,
    reportHref: `/reports?tab=inbox&report=${REPORT_PENDING_ID}`,
    headRemarks: null,
    submittedAt: '2026-12-10T07:20:00Z',
    checkedAt: null,
    canNudge: false,
  },
  {
    key: 'op:op-4',
    operatorId: 'op-4',
    userId: 'usr-4',
    name: 'Ana Lopez',
    position: 'Plant Operator',
    date: '2026-12-10',
    shiftId: 'sh-day',
    shiftCode: 'D1',
    logCount: 5,
    status: 'checked',
    reportId: REPORT_CHECKED_ID,
    reportHref: `/reports?tab=inbox&report=${REPORT_CHECKED_ID}`,
    headRemarks: null,
    submittedAt: '2026-12-10T07:05:00Z',
    checkedAt: '2026-12-10T08:00:00Z',
    canNudge: false,
  },
];

const SAMPLE_SUMMARY: DailyComplianceSummary = {
  total: 4,
  checked: 1,
  pendingReview: 1,
  returned: 1,
  draft: 0,
  missingOverdue: 1,
  inGrace: 0,
  needsAction: 2,
};

describe('DailyAccomplishmentChecks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendNudgeMock.mockResolvedValue({ ok: true, sentAt: '2026-12-10T10:00:00Z' });
  });

  it('shows status indicators, deep-links submitted/returned/checked reports, filters operators, and sends manual nudges', async () => {
    const user = userEvent.setup();
    const toggleOp = vi.fn();
    render(
      <DailyAccomplishmentChecks
        date="2026-12-10"
        items={SAMPLE_ITEMS}
        summary={SAMPLE_SUMMARY}
        filterOpId=""
        onToggleFilterOp={toggleOp}
      />,
    );

    expect(screen.getByText(/Accomplishment Checks/i)).toBeInTheDocument();
    expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument();
    expect(screen.getByText(/Add afternoon chlorine residual readings/i)).toBeInTheDocument();

    // Pending review, returned, and checked rows expose deep-link anchors to /reports?tab=inbox&report=<id>
    const returnedLink = screen.getByRole('link', { name: /Returned ↗/i });
    expect(returnedLink).toHaveAttribute('href', `/reports?tab=inbox&report=${REPORT_RETURNED_ID}`);

    const pendingLink = screen.getByRole('link', { name: /Pending Review ↗/i });
    expect(pendingLink).toHaveAttribute('href', `/reports?tab=inbox&report=${REPORT_PENDING_ID}`);

    const reviewBtn = screen.getByRole('link', { name: /^Review$/i });
    expect(reviewBtn).toHaveAttribute('href', `/reports?tab=inbox&report=${REPORT_PENDING_ID}`);

    const checkedLink = screen.getByRole('link', { name: /Checked ↗/i });
    expect(checkedLink).toHaveAttribute('href', `/reports?tab=inbox&report=${REPORT_CHECKED_ID}`);

    // Clicking an operator name toggles the activity feed operator filter
    await user.click(screen.getByRole('button', { name: 'Juan Dela Cruz' }));
    expect(toggleOp).toHaveBeenCalledWith('op-1');

    // Click Nudge on Maria Santos (missing_overdue)
    const nudgeBtn = screen.getByRole('button', { name: /Nudge Maria Santos for 2026-12-10/i });
    await user.click(nudgeBtn);

    await waitFor(() => {
      expect(sendNudgeMock).toHaveBeenCalledWith({
        targetUserId: 'usr-2',
        reportDate: '2026-12-10',
        shiftTypeId: 'sh-day',
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent(/Reminder sent to Maria Santos/i);
    expect(screen.getByText('Nudged')).toBeInTheDocument();
  });
});

describe('KpiAccomplishmentMatrix', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendNudgeMock.mockResolvedValue({ ok: false, reason: 'cooldown' });
  });

  it('links submitted cells directly and reveals View Logs + Nudge detail bar on missing cells', async () => {
    const user = userEvent.setup();
    const matrix: MatrixData = {
      dates: ['2026-12-09', '2026-12-10'],
      rows: [
        {
          operatorId: 'op-2',
          userId: 'usr-2',
          name: 'Maria Santos',
          position: 'Field Tech',
          cells: {
            '2026-12-09': null,
            '2026-12-10': SAMPLE_ITEMS[1],
          },
          stats: {
            loggedDays: 1,
            submittedDays: 0,
            checkedDays: 0,
            pendingReviewDays: 0,
            returnedDays: 0,
            draftDays: 0,
            missingOverdueDays: 1,
            compliancePct: 0,
            latestPendingReportId: null,
            latestReturnedReportId: null,
            latestCheckedReportId: null,
          },
        },
        {
          operatorId: 'op-3',
          userId: 'usr-3',
          name: 'Pedro Reyes',
          position: 'Plant Operator',
          cells: {
            '2026-12-09': null,
            '2026-12-10': SAMPLE_ITEMS[2],
          },
          stats: {
            loggedDays: 1,
            submittedDays: 1,
            checkedDays: 0,
            pendingReviewDays: 1,
            returnedDays: 0,
            draftDays: 0,
            missingOverdueDays: 0,
            compliancePct: 100,
            latestPendingReportId: REPORT_PENDING_ID,
            latestReturnedReportId: null,
            latestCheckedReportId: null,
          },
        },
      ],
      statsByOperatorId: new Map(),
      summary: {
        total: 2,
        checked: 0,
        pendingReview: 1,
        returned: 0,
        draft: 0,
        missingOverdue: 1,
        inGrace: 0,
        needsAction: 1,
      },
    };

    render(<KpiAccomplishmentMatrix matrix={matrix} />);

    // Pending Review cell links directly to the report inbox
    const revCell = screen.getByRole('link', { name: /Pedro Reyes 2026-12-10: Pending Review/i });
    expect(revCell).toHaveAttribute('href', `/reports?tab=inbox&report=${REPORT_PENDING_ID}`);

    // Clicking a Missing cell opens the inline detail bar with View Logs and Nudge button
    const misCell = screen.getByRole('button', { name: /Maria Santos 2026-12-10: Missing/i });
    await user.click(misCell);

    expect(screen.getByRole('link', { name: /View Logs/i })).toHaveAttribute(
      'href',
      '/activities?d=2026-12-10&op=op-2',
    );
    await user.click(screen.getByRole('button', { name: /^Nudge$/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(/already reminded recently/i);
  });
});

describe('KpiOperatorScorecard accomplishment compliance column', () => {
  it('renders submitted/logged fraction and clickable review/returned deep links', () => {
    const row = {
      op: { id: 'op-1', full_name: 'Juan Dela Cruz', position: 'Plant Operator' },
      dutyDays: 10,
      dutyHours: 80,
      actCount: 15,
      verifiedActs: 14,
      donePms: 4,
      assignedPms: 4,
      pmCompliance: 100,
      plannedDonePms: 4,
      substituteDonePms: 0,
      missedAssignedPms: 0,
      doneJos: 1,
      assignedJos: 1,
      avgTatHours: 6,
      onTimePct: 100,
      compliance: {
        loggedDays: 8,
        submittedDays: 6,
        checkedDays: 5,
        pendingReviewDays: 1,
        returnedDays: 1,
        draftDays: 0,
        missingOverdueDays: 1,
        compliancePct: 75,
        latestPendingReportId: REPORT_PENDING_ID,
        latestReturnedReportId: REPORT_RETURNED_ID,
        latestCheckedReportId: REPORT_CHECKED_ID,
      },
    };

    render(<KpiOperatorScorecard periodDays={30} operatorRows={[row as never]} />);

    expect(screen.getAllByText('6/8').length).toBeGreaterThanOrEqual(1);
    const revLinks = screen.getAllByRole('link', { name: /1 rev ↗/i });
    expect(revLinks[0]).toHaveAttribute('href', `/reports?tab=inbox&report=${REPORT_PENDING_ID}`);
    const retLinks = screen.getAllByRole('link', { name: /1 ret ↗/i });
    expect(retLinks[0]).toHaveAttribute('href', `/reports?tab=inbox&report=${REPORT_RETURNED_ID}`);
  });
});
