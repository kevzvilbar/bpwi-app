import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAdjacentShiftWindows,
  buildShiftReportWindow,
  collectClaimedSourceIds,
  describeShiftWindowSummary,
  filterActivitiesForShiftWindow,
  filterPaviaReadingsForShiftWindow,
  findMatchingUserReport,
  formatReportSheetDateHeader,
  parseShiftTimesFromText,
  resolveDefaultReportTarget,
  resolveShiftScheduleTimes,
  type ShiftTypeWindowInput,
} from '../accomplishment-shift-window.ts';
import type { AccomplishmentReportRow, PaviaDailyReadingForReport } from '../accomplishment-form.ts';
import type { DailyActivityRow } from '../activities/types.ts';

const SHIFT_NIGHT: ShiftTypeWindowInput = {
  id: 'sh-night',
  code: 'NS',
  description: 'Night Shift',
  start_time: '22:00:00',
  end_time: '07:00:00',
  is_off: false,
};

const SHIFT_GRAVEYARD_DESC_ONLY: ShiftTypeWindowInput = {
  id: 'sh-gy',
  code: 'GY',
  description: 'Graveyard 12AM-8AM',
  start_time: null,
  end_time: null,
  is_off: false,
};

const SHIFT_DAY: ShiftTypeWindowInput = {
  id: 'sh-day',
  code: 'DS',
  description: 'Day Shift 8:00 AM - 5:00 PM',
  start_time: '08:00:00',
  end_time: '17:00:00',
  is_off: false,
};

function makeAct(overrides: Partial<DailyActivityRow>): DailyActivityRow {
  return {
    id: 'act-1',
    organization_id: 'org-1',
    activity_date: '2026-04-10',
    logged_by: 'u-1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: null,
    area_code_id: 'area-1',
    site_or_well: 'Pavia Plant',
    block_lot: null,
    activity_type: 'pump_monitoring',
    pm_task_id: null,
    job_order_id: null,
    status: 'submitted',
    started_at: '2026-04-10T14:20:00Z', // 10:20 PM Asia/Manila
    completed_at: '2026-04-10T14:35:00Z',
    gps_lat: null,
    gps_lng: null,
    notes: null,
    details: {},
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    signature_data: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    is_sample: false,
    created_at: '2026-04-10T14:35:00Z',
    updated_at: '2026-04-10T14:35:00Z',
    ...overrides,
  };
}

describe('accomplishment shift-window engine', () => {
  it('parses shift start/end times from descriptions when DB columns are null', () => {
    assert.deepEqual(parseShiftTimesFromText('Night Shift 10PM-7AM'), { startMinutes: 22 * 60, endMinutes: 7 * 60 });
    assert.deepEqual(parseShiftTimesFromText('12MN – 8AM'), { startMinutes: 0, endMinutes: 8 * 60 });
    assert.deepEqual(parseShiftTimesFromText('22:00 - 07:00'), { startMinutes: 22 * 60, endMinutes: 7 * 60 });
    assert.deepEqual(parseShiftTimesFromText('6:30 AM to 2:30 PM'), { startMinutes: 6 * 60 + 30, endMinutes: 14 * 60 + 30 });
    assert.equal(parseShiftTimesFromText('Shift 1-2'), null);

    const resolved = resolveShiftScheduleTimes(SHIFT_GRAVEYARD_DESC_ONLY);
    assert.ok(resolved);
    assert.equal(resolved.source, 'description');
    assert.equal(resolved.startMinutes, 0);
    assert.equal(resolved.endMinutes, 8 * 60);
    assert.equal(resolved.crossesMidnight, false);
    assert.equal(resolved.timeRangeLabel, '12:00 AM – 8:00 AM');
  });

  it('groups an overnight 10:00 PM – 7:00 AM shift across two calendar dates into one report window', () => {
    const win = buildShiftReportWindow('2026-04-10', SHIFT_NIGHT);
    assert.equal(win.mode, 'shift_window');
    assert.equal(win.isOvernight, true);
    assert.equal(win.endDate, '2026-04-11');
    assert.deepEqual(win.queryDates, ['2026-04-10', '2026-04-11']);

    const preMidnight = makeAct({
      id: 'act-pre',
      activity_date: '2026-04-10',
      started_at: '2026-04-10T14:20:00Z', // 10:20 PM Apr 10 Manila
      completed_at: '2026-04-10T14:40:00Z',
    });
    const postMidnight = makeAct({
      id: 'act-post',
      activity_date: '2026-04-11',
      started_at: '2026-04-10T22:15:00Z', // 6:15 AM Apr 11 Manila
      completed_at: '2026-04-10T22:30:00Z',
    });
    const lateWrapUp = makeAct({
      id: 'act-wrap',
      activity_date: '2026-04-11',
      started_at: '2026-04-10T23:45:00Z', // 7:45 AM Apr 11 Manila (within +90m grace)
      completed_at: '2026-04-11T00:00:00Z',
    });
    const afternoonUnrelated = makeAct({
      id: 'act-afternoon',
      activity_date: '2026-04-10',
      started_at: '2026-04-10T06:00:00Z', // 2:00 PM Apr 10 Manila
    });

    const matched = filterActivitiesForShiftWindow({
      activities: [preMidnight, postMidnight, lateWrapUp, afternoonUnrelated],
      window: win,
    });
    assert.deepEqual(matched.map((a) => a.id), ['act-pre', 'act-post', 'act-wrap']);

    // Pavia daily reading taken at 6:30 AM at the end of the 10 PM – 7 AM shift also belongs to Apr 10 Night Shift
    const paviaMorning: PaviaDailyReadingForReport = {
      id: 'pv-1',
      reading_date: '2026-04-11',
      reading_time: '06:30:00',
      power_meter_kwh: 1200,
      intake_raw_m3: 800,
      pre_mmf_m3: 790,
      post_bf_product_m3: 780,
      distribution_m3: 775,
      free_water_m3: 5,
      logged_by_operator_id: 'op-1',
    };
    const scopedPavia = filterPaviaReadingsForShiftWindow({
      readings: [paviaMorning],
      window: win,
    });
    assert.equal(scopedPavia.length, 1);
    assert.equal(scopedPavia[0].id, 'pv-1');
  });

  it('pulls early time-in (11:40 PM – 11:50 PM) into the 12:00 AM – 8:00 AM shift via 60m early-in grace', () => {
    const win = buildShiftReportWindow('2026-04-11', SHIFT_GRAVEYARD_DESC_ONLY);
    assert.equal(win.mode, 'shift_window');
    assert.equal(win.isOvernight, false);
    assert.deepEqual(win.queryDates, ['2026-04-10', '2026-04-11']);

    const earlyIn = makeAct({
      id: 'act-early-in',
      activity_date: '2026-04-10',
      started_at: '2026-04-10T15:40:00Z', // 11:40 PM Apr 10 Manila (20 min before 12:00 AM Apr 11)
      completed_at: '2026-04-10T15:50:00Z',
    });
    const inShift = makeAct({
      id: 'act-in-shift',
      activity_date: '2026-04-11',
      started_at: '2026-04-10T17:15:00Z', // 1:15 AM Apr 11 Manila
      completed_at: '2026-04-10T17:30:00Z',
    });
    const tooEarly = makeAct({
      id: 'act-too-early',
      activity_date: '2026-04-10',
      started_at: '2026-04-10T14:30:00Z', // 10:30 PM Apr 10 Manila (90 min before -> outside 60m grace)
    });

    const matched = filterActivitiesForShiftWindow({
      activities: [earlyIn, inShift, tooEarly],
      window: win,
    });
    assert.deepEqual(matched.map((a) => a.id), ['act-early-in', 'act-in-shift']);
  });

  it('auto-detects yesterday night shift at 7:15 AM and upcoming 12 AM shift at 11:40 PM', () => {
    const shiftsById = new Map([
      [SHIFT_NIGHT.id, SHIFT_NIGHT],
      [SHIFT_GRAVEYARD_DESC_ONLY.id, SHIFT_GRAVEYARD_DESC_ONLY],
      [SHIFT_DAY.id, SHIFT_DAY],
    ]);

    // At 7:15 AM on Apr 11 after Apr 10 Night Shift (10 PM – 7 AM)
    const afterNight = resolveDefaultReportTarget({
      today: '2026-04-11',
      nowMinutes: 7 * 60 + 15,
      assignments: [
        { schedule_date: '2026-04-10', shift_type_id: SHIFT_NIGHT.id },
        { schedule_date: '2026-04-11', shift_type_id: SHIFT_NIGHT.id },
      ],
      shiftsById,
    });
    assert.equal(afterNight.reportDate, '2026-04-10');
    assert.equal(afterNight.shiftTypeId, SHIFT_NIGHT.id);
    assert.match(afterNight.autoDetectedReason ?? '', /overnight shift/i);

    // At 11:40 PM on Apr 10 ahead of Apr 11 12:00 AM – 8:00 AM shift
    const beforeGraveyard = resolveDefaultReportTarget({
      today: '2026-04-10',
      nowMinutes: 23 * 60 + 40,
      assignments: [{ schedule_date: '2026-04-11', shift_type_id: SHIFT_GRAVEYARD_DESC_ONLY.id }],
      shiftsById,
    });
    assert.equal(beforeGraveyard.reportDate, '2026-04-11');
    assert.equal(beforeGraveyard.shiftTypeId, SHIFT_GRAVEYARD_DESC_ONLY.id);
  });

  it('prevents duplicate counting via claimedSourceIds and adjacent-shift tie-breaking', () => {
    const shiftsById = new Map([
      [SHIFT_NIGHT.id, SHIFT_NIGHT],
      [SHIFT_DAY.id, SHIFT_DAY],
    ]);
    const assignments = [
      { schedule_date: '2026-04-10', shift_type_id: SHIFT_NIGHT.id }, // 22:00 Apr 10 – 07:00 Apr 11 (+90m -> 08:30)
      { schedule_date: '2026-04-11', shift_type_id: SHIFT_DAY.id },   // 08:00 Apr 11 – 17:00 Apr 11 (-60m -> 07:00)
    ];

    // An activity at 8:10 AM Apr 11 falls inside Day Shift core hours AND Night Shift's +90m grace.
    // Adjacent-shift tie-breaker must keep it in Day Shift and exclude it from Night Shift.
    const act810 = makeAct({
      id: 'act-810',
      activity_date: '2026-04-11',
      started_at: '2026-04-11T00:10:00Z', // 8:10 AM Manila
    });
    // An activity at 7:20 AM explicitly tagged to Night Shift stays with Night Shift.
    const act720Night = makeAct({
      id: 'act-720-ns',
      activity_date: '2026-04-11',
      shift_type_id: SHIFT_NIGHT.id,
      started_at: '2026-04-10T23:20:00Z', // 7:20 AM Manila
    });

    const nightWin = buildShiftReportWindow('2026-04-10', SHIFT_NIGHT);
    const nightAdj = buildAdjacentShiftWindows({
      reportDate: '2026-04-10',
      targetShiftId: SHIFT_NIGHT.id,
      assignments,
      shiftsById,
    });
    const nightMatched = filterActivitiesForShiftWindow({
      activities: [act810, act720Night],
      window: nightWin,
      adjacentWindows: nightAdj,
    });
    assert.deepEqual(nightMatched.map((a) => a.id), ['act-720-ns']);

    const dayWin = buildShiftReportWindow('2026-04-11', SHIFT_DAY);
    const dayAdj = buildAdjacentShiftWindows({
      reportDate: '2026-04-11',
      targetShiftId: SHIFT_DAY.id,
      assignments,
      shiftsById,
    });
    const dayMatched = filterActivitiesForShiftWindow({
      activities: [act810, act720Night],
      window: dayWin,
      adjacentWindows: dayAdj,
    });
    assert.deepEqual(dayMatched.map((a) => a.id), ['act-810']);

    // Already claimed on another saved report -> excluded even if inside window
    const savedNightReport = {
      id: 'rep-night',
      report_date: '2026-04-10',
      shift_type_id: SHIFT_NIGHT.id,
      operator_id: 'op-1',
      submitted_by: 'u-1',
      is_sample: false,
      entries: [{ id: 'e1', source_activity_id: 'act-810' }],
    } as unknown as AccomplishmentReportRow;
    const claimed = collectClaimedSourceIds({
      reports: [savedNightReport],
      excludeReportId: null,
      userId: 'u-1',
      operatorId: 'op-1',
    });
    const afterClaim = filterActivitiesForShiftWindow({
      activities: [act810],
      window: dayWin,
      claimedSourceIds: claimed,
    });
    assert.equal(afterClaim.length, 0);
  });

  it('matches saved reports by (report_date + shift_type_id) for same-day double shifts', () => {
    const repGy = {
      id: 'rep-gy',
      report_date: '2026-04-11',
      shift_type_id: SHIFT_GRAVEYARD_DESC_ONLY.id,
      operator_id: 'op-1',
      submitted_by: 'u-1',
      is_sample: false,
    } as unknown as AccomplishmentReportRow;
    const repNs = {
      id: 'rep-ns',
      report_date: '2026-04-11',
      shift_type_id: SHIFT_NIGHT.id,
      operator_id: 'op-1',
      submitted_by: 'u-1',
      is_sample: false,
    } as unknown as AccomplishmentReportRow;

    assert.equal(
      findMatchingUserReport([repGy, repNs], {
        reportDate: '2026-04-11',
        shiftTypeId: SHIFT_GRAVEYARD_DESC_ONLY.id,
        userId: 'u-1',
        operatorId: 'op-1',
      })?.id,
      'rep-gy',
    );
    assert.equal(
      findMatchingUserReport([repGy, repNs], {
        reportDate: '2026-04-11',
        shiftTypeId: SHIFT_NIGHT.id,
        userId: 'u-1',
        operatorId: 'op-1',
      })?.id,
      'rep-ns',
    );
    // Picking a 3rd shift on Apr 11 that has no report yet returns null (does not overwrite rep-gy)
    assert.equal(
      findMatchingUserReport([repGy], {
        reportDate: '2026-04-11',
        shiftTypeId: SHIFT_DAY.id,
        userId: 'u-1',
        operatorId: 'op-1',
      }),
      null,
    );
  });

  it('formats BPEMS-F-002 header dates with overnight spans and shift window times', () => {
    assert.equal(
      formatReportSheetDateHeader('2026-04-10', SHIFT_NIGHT),
      'APRIL 10–11, 2026 (10:00 PM – 7:00 AM)',
    );
    assert.equal(
      formatReportSheetDateHeader('2026-04-30', SHIFT_NIGHT),
      'APRIL 30–MAY 1, 2026 (10:00 PM – 7:00 AM)',
    );
    assert.equal(
      formatReportSheetDateHeader('2026-12-31', SHIFT_NIGHT),
      'DECEMBER 31, 2026–JANUARY 1, 2027 (10:00 PM – 7:00 AM)',
    );
    assert.equal(formatReportSheetDateHeader('2026-04-11', SHIFT_DAY), 'APRIL 11, 2026');
    assert.equal(formatReportSheetDateHeader('2026-04-11', null), 'APRIL 11, 2026');

    const summary = describeShiftWindowSummary(buildShiftReportWindow('2026-04-10', SHIFT_NIGHT));
    assert.match(summary, /NS · 10:00 PM – 7:00 AM \(2026-04-10 → 2026-04-11, incl\. -60m \/ \+90m grace\)/);
  });
});
