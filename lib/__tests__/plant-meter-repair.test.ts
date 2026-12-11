import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPlantMeterRepairPayload,
  describePlantMeterRepair,
  hydratePlantMeterRepairDetails,
  INITIAL_PLANT_METER_REPAIR_STATE,
  PLANT_METER_REPAIR_ACTIVITY_TYPE,
  PLANT_METER_REPAIR_PLUGIN,
  validatePlantMeterRepair,
} from '../activities/plant-meter-repair.ts';
import { ACTIVITY_PLUGINS, getActivityPlugin } from '../activities/registry.ts';
import { resolveActivityTypeFromPm } from '../activity-types.ts';
import { filterLocationsForActivity, getActivityLocationScopeLabel } from '../site-topology.ts';

describe('plant_meter_repair activity plugin', () => {
  it('registers plant_meter_repair under plant category and stays completely separate from customer meter_replacement', () => {
    const plugin = getActivityPlugin(PLANT_METER_REPAIR_ACTIVITY_TYPE);
    const customerReplacement = getActivityPlugin('meter_replacement');
    assert.ok(plugin, 'plant_meter_repair must be registered in ACTIVITY_PLUGINS');
    assert.ok(customerReplacement, 'customer meter_replacement must remain registered');
    assert.equal(plugin.id, 'plant_meter_repair');
    assert.equal(plugin.category, 'plant');
    assert.equal(customerReplacement.category, 'metering');
    assert.equal(plugin.skipDefaultAccountTelemetry, true);
    assert.ok(ACTIVITY_PLUGINS.some((p) => p.id === PLANT_METER_REPAIR_PLUGIN.id));
  });

  it('validates Pavia Plant site scope, required repair action, and numeric readings', () => {
    assert.match(
      validatePlantMeterRepair(
        { ...INITIAL_PLANT_METER_REPAIR_STATE, repairAction: 'Cleared impeller' },
        'Wakeboard Plant',
      ) ?? '',
      /only be logged at Pavia Plant/i,
    );
    assert.match(
      validatePlantMeterRepair({ ...INITIAL_PLANT_METER_REPAIR_STATE, repairAction: '   ' }, 'Pavia Plant') ?? '',
      /repair or servicing action/i,
    );
    assert.match(
      validatePlantMeterRepair(
        { ...INITIAL_PLANT_METER_REPAIR_STATE, repairAction: 'Cleaned', meterReadingAfter: '-5' },
        'Pavia Plant',
      ) ?? '',
      /non-negative/i,
    );
    assert.equal(
      validatePlantMeterRepair(
        {
          ...INITIAL_PLANT_METER_REPAIR_STATE,
          meterKey: 'distribution_m3',
          repairAction: 'Freed jammed register gear and tested flow',
          meterReadingBefore: '41200',
          meterReadingAfter: '41205',
        },
        'Pavia Plant',
      ),
      null,
    );
  });

  it('builds, hydrates, and describes payloads round-trip', () => {
    const payload = buildPlantMeterRepairPayload({
      ...INITIAL_PLANT_METER_REPAIR_STATE,
      meterKey: 'intake_raw_m3',
      meterLabel: 'Intake Raw Water Meter',
      issueFound: 'Stuck register / impeller',
      repairAction: 'Flushed strainer and replaced register gear',
      meterReadingBefore: '1000',
      meterReadingAfter: '1004.5',
      partsUsed: 'Brass gear + O-ring',
      returnedToService: 'Yes',
    });
    assert.equal(payload.meterKey, 'intake_raw_m3');
    assert.equal(payload.meterReadingBefore, 1000);
    assert.equal(payload.meterReadingAfter, 1004.5);

    const hydrated = hydratePlantMeterRepairDetails(payload);
    assert.equal(hydrated.meterKey, 'intake_raw_m3');
    assert.equal(hydrated.repairAction, 'Flushed strainer and replaced register gear');
    assert.equal(hydrated.meterReadingAfter, '1004.5');

    const telemetry = describePlantMeterRepair(payload);
    assert.ok(telemetry.some((t) => t.includes('Intake Raw Water Meter')));
    assert.ok(telemetry.some((t) => t.includes('1000 → 1004.5 m³')));
  });

  it('restricts site-topology catalog to Pavia Plant only and routes PM titles cleanly', () => {
    const sites = [
      { name: 'Pavia Plant', site_type: 'plant', is_active: true },
      { name: 'Wakeboard Plant', site_type: 'plant', is_active: true },
      { name: 'BAR Phase 1', site_type: 'zone', is_active: true },
    ];
    const filtered = filterLocationsForActivity(sites, PLANT_METER_REPAIR_ACTIVITY_TYPE);
    assert.deepEqual(filtered.map((s) => s.name), ['Pavia Plant']);
    assert.equal(getActivityLocationScopeLabel(PLANT_METER_REPAIR_ACTIVITY_TYPE), 'Pavia Plant only');
    assert.equal(resolveActivityTypeFromPm({ title: 'Pavia Plant Meter Repair' }), 'plant_meter_repair');
    assert.equal(resolveActivityTypeFromPm({ title: 'Customer Meter Replacement' }), 'meter_replacement');
  });
});
