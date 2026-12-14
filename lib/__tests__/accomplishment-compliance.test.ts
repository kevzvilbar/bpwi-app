import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyAccomplishmentChecks,
  buildInboxReportHref,
  buildKpiAccomplishmentMatrix,
  buildMyReportHref,
  isPostShiftGraceElapsed,
  parseReportDeepLinkParams,
  resolveDeepLinkInboxState,
} from '../accomplishment-compliance.ts';

const DAY_SHIFT = { id: 'shift-day', code: '6A-2P', start_time: '06:00', end_time: '14:00', is_off: false };
const NIGHT_SHIFT = { id: 'shift-night', code: '10P-7A', start_time: '22:00', end_time: '07:00', is_off: false };

describe('isPostShiftGraceElapsed (90-minute grace window)', () => {
  it('enforces exact 90-minute boundary for day shifts', () => {
    // Shift ends 14:00 -> grace ends 15:30 (930 min)
    assert.equal(
      isPostShiftGraceElapsed({
        date: '2026-12-10',
        shift: DAY_SHIFT,
        nowManilaDate: '2026-12-10',
        nowManilaMinutes: 15 * 60 + 29,
      }),
      false,
    );
    assert.equal(
      isPostShiftGraceElapsed({
        date: '2026-12-10',
        shift: DAY_SHIFT,
        nowManilaDate: '2026-12-10',
        nowManilaMinutes: 15 * 60 + 30,
      }),
      true,
    );
  });

  it('rolls overnight shifts to next morning + 90 minutes', () => {
    // 22:00 - 07:00 on Dec 10 ends Dec 11 at 07:00 -> grace ends Dec 11 at 08:30
    assert.equal(
      isPostShiftGraceElapsed({
        date: '2026-12-10',
        shift: NIGHT_SHIFT,
        nowManilaDate: '2026-12-10',
        nowManilaMinutes: 23 * 60 + 55,
      }),
      false,
    );
    assert.equal(
      isPostShiftGraceElapsed({
        date: '2026-12-10',
        shift: NIGHT_SHIFT,
        nowManilaDate: '2026-12-11',
        nowManilaMinutes: 8 * 60 + 29,
      }),
      false,
    );
    assert.equal(
      isPostShiftGraceElapsed({
        date: '2026-12-10',
        shift: NIGHT_SHIFT,
        nowManilaDate: '2026-12-11',
        nowManilaMinutes: 8 * 60 + 30,
      }),
      true,
    );
  });

  it('defaults unscheduled logs to midnight + 90 minutes (01:30 next morning)', () => {
    assert.equal(
      isPostShiftGraceElapsed({
        date: '2026-12-10',
        shift: null,
        nowManilaDate: '2026-12-11',
        nowManilaMinutes: 89,
      }),
      false,
    );
    assert.equal(
      isPostShiftGraceElapsed({
        date: '2026-12-10',
        shift: null,
        nowManilaDate: '2026-12-11',
        nowManilaMinutes: 90,
      }),
      true,
    );
  });
});

describe('buildDailyAccomplishmentChecks', () => {
  const operators = [
    { id: 'op-1', full_name: 'Alice Lead', position: 'Plant Operator' },
    { id: 'op-2', full_name: 'Bob Logger', position: 'Field Tech' },
    { id: 'op-3', full_name: 'Carl CrewOnly', position: 'Helper' },
    { id: 'op-4', full_name: 'Dana SampleOnly', position: 'Trainee' },
    { id: 'op-5', full_name: 'Eli Returned', position: 'Pump Operator' },
    { id: 'op-6', full_name: 'Fay Pending', position: 'Meter Tech' },
    { id: 'op-7', full_name: 'Gus Checked', position: 'Field Tech' },
  ];
  const userLinks = operators.map((op, i) => ({
    id: `00000000-0000-0000-0000-00000000000${i + 1}`,
    operator_id: op.id,
    full_name: op.full_name,
    is_active: true,
  }));

  it('includes only Lead/Logger real logs, skips sample/zero-log staff, and ranks statuses accurately', () => {
    const { items, summary } = buildDailyAccomplishmentChecks({
      date: '2026-12-10',
      nowManilaDate: '2026-12-10',
      nowManilaMinutes: 16 * 60, // 4:00 PM -> day shift (ends 14:00) is past 90m grace; night shift is in_grace
      operators,
      userLinks,
      shifts: [DAY_SHIFT, NIGHT_SHIFT],
      assignments: [
        { operator_id: 'op-1', schedule_date: '2026-12-10', shift_type_id: DAY_SHIFT.id },
        { operator_id: 'op-2', schedule_date: '2026-12-10', shift_type_id: NIGHT_SHIFT.id },
        { operator_id: 'op-5', schedule_date: '2026-12-10', shift_type_id: DAY_SHIFT.id },
        { operator_id: 'op-6', schedule_date: '2026-12-10', shift_type_id: DAY_SHIFT.id },
        { operator_id: 'op-7', schedule_date: '2026-12-10', shift_type_id: DAY_SHIFT.id },
      ],
      activities: [
        { id: 'a1', activity_date: '2026-12-10', lead_operator_id: 'op-1', logged_by: userLinks[0].id, is_sample: false },
        { id: 'a2', activity_date: '2026-12-10', lead_operator_id: null, logged_by: userLinks[1].id, is_sample: false },
        // Sample log for op-4 must be ignored
        { id: 'a3', activity_date: '2026-12-10', lead_operator_id: 'op-4', logged_by: userLinks[3].id, is_sample: true },
        { id: 'a4', activity_date: '2026-12-10', lead_operator_id: 'op-5', logged_by: userLinks[4].id, is_sample: false },
        { id: 'a5', activity_date: '2026-12-10', lead_operator_id: 'op-6', logged_by: userLinks[5].id, is_sample: false },
        { id: 'a6', activity_date: '2026-12-10', lead_operator_id: 'op-7', logged_by: userLinks[6].id, is_sample: false },
      ],
      reports: [
        {
          id: '11111111-1111-1111-1111-111111111115',
          report_date: '2026-12-10',
          operator_id: 'op-5',
          status: 'returned',
          head_remarks: 'Add meter serial',
        },
        {
          id: '11111111-1111-1111-1111-111111111116',
          report_date: '2026-12-10',
          operator_id: 'op-6',
          status: 'submitted',
        },
        {
          id: '11111111-1111-1111-1111-111111111117',
          report_date: '2026-12-10',
          operator_id: 'op-7',
          status: 'checked',
        },
      ],
    });

    // op-3 (no logs) and op-4 (sample only) must NOT appear
    assert.equal(items.some((x) => x.operatorId === 'op-3'), false);
    assert.equal(items.some((x) => x.operatorId === 'op-4'), false);

    // Order: returned (op-5) -> missing_overdue (op-1) -> submitted (op-6) -> in_grace (op-2) -> checked (op-7)
    assert.deepEqual(
      items.map((x) => [x.operatorId, x.status, x.canNudge]),
      [
        ['op-5', 'returned', true],
        ['op-1', 'missing_overdue', true],
        ['op-6', 'submitted', false],
        ['op-2', 'in_grace', false],
        ['op-7', 'checked', false],
      ],
    );

    // Linkable reports generate direct inbox deep-links
    assert.equal(items[0].reportHref, '/reports?tab=inbox&report=11111111-1111-1111-1111-111111111115');
    assert.equal(items[1].reportHref, null);
    assert.equal(items[2].reportHref, '/reports?tab=inbox&report=11111111-1111-1111-1111-111111111116');
    assert.equal(items[4].reportHref, '/reports?tab=inbox&report=11111111-1111-1111-1111-111111111117');

    assert.deepEqual(summary, {
      total: 5,
      checked: 1,
      pendingReview: 1,
      returned: 1,
      draft: 0,
      missingOverdue: 1,
      inGrace: 1,
      needsAction: 2,
    });
  });

  it('attributes proxy-logged activities strictly to Lead Operator so admin submitters are never flagged Missing', () => {
    const adminUserId = '00000000-0000-0000-0000-000000000099';
    const ops = [{ id: 'op-1', full_name: 'Jose Marie Alipala Jr', position: 'Operator' }];
    const users = [
      { id: '00000000-0000-0000-0000-000000000001', operator_id: 'op-1', full_name: 'Jose Marie Alipala Jr', is_active: true },
      { id: adminUserId, operator_id: null, full_name: 'Kevin Vilbar', is_active: true },
    ];
    const { items } = buildDailyAccomplishmentChecks({
      date: '2026-12-14',
      nowManilaDate: '2026-12-14',
      nowManilaMinutes: 19 * 60,
      operators: ops,
      userLinks: users,
      shifts: [DAY_SHIFT],
      assignments: [{ operator_id: 'op-1', schedule_date: '2026-12-14', shift_type_id: DAY_SHIFT.id }],
      activities: [
        { id: 'act-proxy', activity_date: '2026-12-14', lead_operator_id: 'op-1', logged_by: adminUserId, is_sample: false },
      ],
      reports: [],
    });

    assert.equal(items.length, 1);
    assert.equal(items[0].operatorId, 'op-1');
    assert.equal(items[0].logCount, 1);
    assert.equal(items.some((x) => x.userId === adminUserId), false);
  });
});

describe('buildKpiAccomplishmentMatrix', () => {
  it('computes multi-day grid cells and full-window operator compliance percentages', () => {
    const ops = [{ id: 'op-1', full_name: 'Alice Lead', position: 'Plant Operator' }];
    const users = [{ id: '00000000-0000-0000-0000-000000000001', operator_id: 'op-1', full_name: 'Alice Lead', is_active: true }];
    const matrix = buildKpiAccomplishmentMatrix({
      startDate: '2026-12-04',
      anchorDate: '2026-12-10',
      matrixDays: 7,
      nowManilaDate: '2026-12-11',
      nowManilaMinutes: 10 * 60,
      operators: ops,
      userLinks: users,
      shifts: [DAY_SHIFT],
      assignments: [
        { operator_id: 'op-1', schedule_date: '2026-12-08', shift_type_id: DAY_SHIFT.id },
        { operator_id: 'op-1', schedule_date: '2026-12-09', shift_type_id: DAY_SHIFT.id },
        { operator_id: 'op-1', schedule_date: '2026-12-10', shift_type_id: DAY_SHIFT.id },
      ],
      activities: [
        { id: 'a1', activity_date: '2026-12-08', lead_operator_id: 'op-1', is_sample: false },
        { id: 'a2', activity_date: '2026-12-09', lead_operator_id: 'op-1', is_sample: false },
        { id: 'a3', activity_date: '2026-12-10', lead_operator_id: 'op-1', is_sample: false },
      ],
      reports: [
        { id: '11111111-1111-1111-1111-111111111108', report_date: '2026-12-08', operator_id: 'op-1', status: 'checked' },
        { id: '11111111-1111-1111-1111-111111111109', report_date: '2026-12-09', operator_id: 'op-1', status: 'submitted' },
      ],
    });

    assert.equal(matrix.dates.length, 7);
    assert.equal(matrix.rows.length, 1);
    const stats = matrix.statsByOperatorId.get('op-1')!;
    assert.equal(stats.loggedDays, 3);
    assert.equal(stats.submittedDays, 2);
    assert.equal(stats.checkedDays, 1);
    assert.equal(stats.pendingReviewDays, 1);
    assert.equal(stats.missingOverdueDays, 1);
    assert.equal(stats.compliancePct, 67);
    assert.equal(stats.latestPendingReportId, '11111111-1111-1111-1111-111111111109');
  });
});

describe('deep-link URL builders, parser, and inbox state resolver', () => {
  it('builds and validates safe UUID and ISO date query params', () => {
    const repId = '11111111-1111-1111-1111-111111111111';
    const shiftId = '22222222-2222-2222-2222-222222222222';
    assert.equal(buildInboxReportHref(repId), `/reports?tab=inbox&report=${repId}`);
    assert.equal(buildMyReportHref('2026-12-10', shiftId), `/reports?tab=my&date=2026-12-10&shift=${shiftId}`);
    assert.equal(buildMyReportHref('2026-12-10', 'not-a-uuid'), '/reports?tab=my&date=2026-12-10');

    const parsed = parseReportDeepLinkParams({
      tab: 'inbox',
      report: repId,
      date: 'bad-date',
      shift: 'bad-shift',
    });
    assert.deepEqual(parsed, { tab: 'inbox', reportId: repId, date: null, shiftId: null });
  });

  it('auto-aligns inbox filter and scope so deep-linked reports are never hidden', () => {
    assert.deepEqual(
      resolveDeepLinkInboxState({ status: 'returned', assigned_head_id: 'head-other' }, 'head-me', 'mine'),
      { inboxFilter: 'all', inboxScope: 'org' },
    );
    assert.deepEqual(
      resolveDeepLinkInboxState({ status: 'checked', assigned_head_id: 'head-me' }, 'head-me', 'mine'),
      { inboxFilter: 'checked', inboxScope: 'mine' },
    );
    assert.deepEqual(
      resolveDeepLinkInboxState({ status: 'submitted', assigned_head_id: 'head-me' }, 'head-me', 'mine'),
      { inboxFilter: 'pending', inboxScope: 'mine' },
    );
  });
});

describe('shift-window attribution (1h early-in, 90m late-out, overnight & Rest Day spillover)', () => {
  const EVENING_SHIFT = {
    id: 'shift-eve',
    code: '4P-12M',
    description: '4PM-12MN',
    start_time: '16:00',
    end_time: '00:00',
    is_off: false,
  };
  const MIDNIGHT_SHIFT = {
    id: 'shift-mid',
    code: '12M-8A',
    description: '12MN-8AM',
    start_time: '00:00',
    end_time: '08:00',
    is_off: false,
  };
  const DESC_ONLY_NIGHT = {
    id: 'shift-desc-night',
    code: 'N1',
    description: '10PM-7AM',
    start_time: null,
    end_time: null,
    is_off: false,
  };
  const OFF_SHIFT = { id: 'shift-off', code: 'RD', start_time: null, end_time: null, is_off: true };
  const REST_AREA_ID = 'area-rest';

  const toledo = { id: 'op-toledo', full_name: 'Rheynante Toledo', position: 'Water Supply Specialist' };
  const toledoUser = {
    id: '00000000-0000-0000-0000-000000000099',
    operator_id: toledo.id,
    full_name: toledo.full_name,
    is_active: true,
  };

  it('attributes past-midnight logs from Tue evening shift to Tue instead of flagging Wed Rest Day as MIS', () => {
    const matrix = buildKpiAccomplishmentMatrix({
      startDate: '2026-12-06',
      anchorDate: '2026-12-12',
      matrixDays: 7,
      nowManilaDate: '2026-12-12',
      nowManilaMinutes: 14 * 60,
      operators: [toledo],
      userLinks: [toledoUser],
      shifts: [EVENING_SHIFT, OFF_SHIFT],
      nonWorkingAreaIds: new Set([REST_AREA_ID]),
      assignments: [
        { operator_id: toledo.id, schedule_date: '2026-12-08', shift_type_id: EVENING_SHIFT.id },
        // Wed Dec 9 marked Rest Day both by off-shift and by rest-category area code
        { operator_id: toledo.id, schedule_date: '2026-12-09', shift_type_id: OFF_SHIFT.id, area_code_id: REST_AREA_ID },
      ],
      activities: [
        {
          id: 'act-tue-main',
          activity_date: '2026-12-08',
          lead_operator_id: toledo.id,
          started_at: '2026-12-08T18:30:00+08:00',
          is_sample: false,
        },
        // Logged at 00:35 AM on Wed Dec 9 (within 90m late-out window of Tue 4P-12M shift)
        {
          id: 'act-wed-0035',
          activity_date: '2026-12-09',
          lead_operator_id: toledo.id,
          started_at: '2026-12-09T00:35:00+08:00',
          is_sample: false,
        },
        // Extended duty wrap-up at 02:15 AM on Wed Dec 9 (within Rest Day 180m spillover)
        {
          id: 'act-wed-0215',
          activity_date: '2026-12-09',
          lead_operator_id: toledo.id,
          started_at: '2026-12-09T02:15:00+08:00',
          is_sample: false,
        },
      ],
      reports: [
        {
          id: '11111111-1111-1111-1111-111111111108',
          report_date: '2026-12-08',
          operator_id: toledo.id,
          status: 'checked',
        },
      ],
    });

    const row = matrix.rows[0];
    assert.equal(row.cells['2026-12-08']?.status, 'checked');
    assert.equal(row.cells['2026-12-08']?.logCount, 3);
    assert.equal(row.cells['2026-12-09'] ?? null, null, 'Wed Rest Day must NOT show MIS for Tue post-midnight logs');
    assert.equal(row.stats.loggedDays, 1);
    assert.equal(row.stats.submittedDays, 1);
    assert.equal(row.stats.compliancePct, 100);
  });

  it('attributes 1-hour early-in logs before midnight shift to next day and leaves Rest Day clean', () => {
    const matrix = buildKpiAccomplishmentMatrix({
      startDate: '2026-12-08',
      anchorDate: '2026-12-09',
      matrixDays: 2,
      nowManilaDate: '2026-12-10',
      nowManilaMinutes: 10 * 60,
      operators: [toledo],
      userLinks: [toledoUser],
      shifts: [MIDNIGHT_SHIFT, OFF_SHIFT],
      assignments: [
        { operator_id: toledo.id, schedule_date: '2026-12-08', shift_type_id: OFF_SHIFT.id },
        { operator_id: toledo.id, schedule_date: '2026-12-09', shift_type_id: MIDNIGHT_SHIFT.id },
      ],
      activities: [
        // 45 minutes early at 11:15 PM on Tue Rest Day before Wed 12MN-8AM shift
        {
          id: 'act-early-in',
          activity_date: '2026-12-08',
          lead_operator_id: toledo.id,
          created_at: '2026-12-08T23:15:00+08:00',
          is_sample: false,
        },
      ],
      reports: [
        {
          id: '11111111-1111-1111-1111-111111111109',
          report_date: '2026-12-09',
          operator_id: toledo.id,
          status: 'checked',
        },
      ],
    });

    const row = matrix.rows[0];
    assert.equal(row.cells['2026-12-08'] ?? null, null, 'Tue Rest Day must NOT show MIS for 11:15 PM early-in');
    assert.equal(row.cells['2026-12-09']?.status, 'checked');
    assert.equal(row.stats.compliancePct, 100);
  });

  it('honors claimed source_activity_id for long OT, still flags genuine daytime Rest Day call-outs, and ignores cross-day created_at on backdated logs', () => {
    const matrix = buildKpiAccomplishmentMatrix({
      startDate: '2026-12-07',
      anchorDate: '2026-12-09',
      matrixDays: 3,
      nowManilaDate: '2026-12-10',
      nowManilaMinutes: 12 * 60,
      operators: [toledo],
      userLinks: [toledoUser],
      shifts: [DAY_SHIFT, DESC_ONLY_NIGHT, OFF_SHIFT],
      assignments: [
        { operator_id: toledo.id, schedule_date: '2026-12-07', shift_type_id: DAY_SHIFT.id },
        { operator_id: toledo.id, schedule_date: '2026-12-08', shift_type_id: DESC_ONLY_NIGHT.id },
        { operator_id: toledo.id, schedule_date: '2026-12-09', shift_type_id: OFF_SHIFT.id },
      ],
      activities: [
        // Backdated Dec 7 log typed in on Dec 8 during shift — created_at date != activity_date, so stays on Dec 7
        {
          id: 'act-backdated',
          activity_date: '2026-12-07',
          lead_operator_id: toledo.id,
          created_at: '2026-12-08T22:30:00+08:00',
          is_sample: false,
        },
        // 5-hour extended OT on Dec 9 at 12:00 PM claimed explicitly in Dec 8's submitted report
        {
          id: 'act-claimed-ot',
          activity_date: '2026-12-09',
          lead_operator_id: toledo.id,
          started_at: '2026-12-09T12:00:00+08:00',
          is_sample: false,
        },
        // Unclaimed genuine daytime emergency call-out at 15:00 on Wed Rest Day (well outside 10PM-7AM window)
        {
          id: 'act-real-callout',
          activity_date: '2026-12-09',
          lead_operator_id: toledo.id,
          started_at: '2026-12-09T15:00:00+08:00',
          is_sample: false,
        },
      ],
      reports: [
        {
          id: '11111111-1111-1111-1111-111111111107',
          report_date: '2026-12-07',
          operator_id: toledo.id,
          status: 'checked',
        },
        {
          id: '11111111-1111-1111-1111-111111111108',
          report_date: '2026-12-08',
          operator_id: toledo.id,
          status: 'checked',
          entries: [{ source_activity_id: 'act-claimed-ot' }],
        },
      ],
    });

    const row = matrix.rows[0];
    assert.equal(row.cells['2026-12-07']?.status, 'checked');
    assert.equal(row.cells['2026-12-07']?.logCount, 1);
    assert.equal(row.cells['2026-12-08']?.status, 'checked');
    assert.equal(row.cells['2026-12-08']?.logCount, 1);
    // Genuine unclaimed afternoon call-out on Rest Day is still tracked
    assert.equal(row.cells['2026-12-09']?.status, 'missing_overdue');
    assert.equal(row.cells['2026-12-09']?.logCount, 1);
  });
});

