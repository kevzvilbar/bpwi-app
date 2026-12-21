import { it } from 'node:test';
import assert from 'node:assert/strict';
import { buildAreaReport, resolvePeriod } from '../area-report.ts';
import { PRESSURE_AREAS, pressureStats } from '../pressure.ts';
import { validateActivityDetails } from '../activities/registry.ts';
import { INITIAL_ACTIVITY_DETAIL_FIELDS } from '../activity-logger-details.ts';

it('requires a pressure, accepting zero and decimal values', () => {
  for (const pressurePsi of ['', ' ', '-1', 'Infinity', '0', '5.25']) {
    const err = validateActivityDetails({ activityType:'pressure_monitoring', startedHHMM:'', completedHHMM:'',
      details: { ...INITIAL_ACTIVITY_DETAIL_FIELDS, pressurePsi } });
    assert.equal(!err, ['0','5.25'].includes(pressurePsi));
  }
});

for (const kind of ['week','month'] as const) it('reports pressure by saved area and historical minimum per ' + kind, () => {
  const activities = PRESSURE_AREAS.flatMap(area => [0,5,6].map((psi,i) => ({
    id: area + i, site_or_well: 'Far end', activity_type:'pressure_monitoring', activity_date:'2026-12-21',
    status:'submitted', details:{ pressureArea:area, pressurePointId:area, pressurePsi:psi, minimumPsi:i===2 ? 7 : 5 },
  })));
  const base = activities[0];
  const report = buildAreaReport({ areas: PRESSURE_AREAS, period: resolvePeriod(kind,base.activity_date),
    data: { activities:[...activities,{...base,status:'draft'},{...base,status:'flagged'},{...base,is_sample:true},
      {...base,activity_type:'low_pressure'},{...base,activity_date:'2026-10-01'}],jobOrders:[],pmTasks:[],incidents:[] } });
  assert.equal(report.combined?.current.pressure.length,15);
  for (const sec of report.sections) {
    const stats = pressureStats(sec.current.pressure);
    assert.equal(stats.count,3);
    assert.equal(stats.min?.psi,0);
    assert.equal(stats.low,2);
    assert.equal(stats.avg,11/3);
  }
});
