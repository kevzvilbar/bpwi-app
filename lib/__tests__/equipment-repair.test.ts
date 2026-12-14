import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEquipmentRepairPayload,
  describeEquipmentRepair,
  EQUIPMENT_REPAIR_ACTIVITY_TYPE,
  EQUIPMENT_REPAIR_PLUGIN,
  hydrateEquipmentRepairDetails,
  INITIAL_EQUIPMENT_REPAIR_STATE,
  validateEquipmentRepair,
} from '../activities/equipment-repair.ts';
import { ACTIVITY_PLUGINS } from '../activities/registry.ts';
import {
  ACTIVITY_BY_ID,
  type DailyActivityRow,
  type MeterTestCalculation,
} from '../activity-types.ts';
import {
  buildActivityDetailsPayload,
  hydrateActivityDetailFields,
  INITIAL_ACTIVITY_DETAIL_FIELDS,
} from '../activity-logger-details.ts';
import { findJobOrderSlaByActivityType } from '../job-order-sla.ts';

const EMPTY_METER_CALC: MeterTestCalculation = {
  err1: null,
  err2: null,
  err3: null,
  avgErr: null,
  verdict: null,
  recommendation: null,
};

describe('equipment_repair activity plugin', () => {
  it('registers in ACTIVITY_PLUGINS and maps to OTHERS (EQUIP REPAIR) on BPEMS-F-002', () => {
    assert.equal(ACTIVITY_BY_ID[EQUIPMENT_REPAIR_ACTIVITY_TYPE]?.id, EQUIPMENT_REPAIR_PLUGIN.id);
    assert.equal(ACTIVITY_BY_ID[EQUIPMENT_REPAIR_ACTIVITY_TYPE]?.label, EQUIPMENT_REPAIR_PLUGIN.label);
    assert.ok(ACTIVITY_PLUGINS.includes(EQUIPMENT_REPAIR_PLUGIN));
    assert.deepEqual(EQUIPMENT_REPAIR_PLUGIN.formColumn, {
      column_id: null,
      others_specify: 'EQUIP REPAIR',
    });
  });

  it('registers a 24h high-priority SLA preset', () => {
    const sla = findJobOrderSlaByActivityType(EQUIPMENT_REPAIR_ACTIVITY_TYPE);
    assert.ok(sla);
    assert.equal(sla.slaHours, 24);
    assert.equal(sla.defaultPriority, 'high');
  });

  it('validates equipmentName and at least one of issueFound or actionTaken', () => {
    assert.match(validateEquipmentRepair(INITIAL_EQUIPMENT_REPAIR_STATE) ?? '', /equipment or pump name/i);
    assert.match(
      validateEquipmentRepair({
        ...INITIAL_EQUIPMENT_REPAIR_STATE,
        equipmentName: 'Chlorine Dosing Pump',
      }) ?? '',
      /issue found or the repair/i,
    );
    assert.equal(
      validateEquipmentRepair({
        equipmentName: 'Chlorine Dosing Pump',
        issueFound: 'Foot valve clogged',
        actionTaken: 'Flushed line and cleaned foot valve',
        partsUsed: 'PTFE tape',
        statusAfterRepair: 'Operational',
      }),
      null,
    );
  });

  it('builds and hydrates details cleanly via logger helpers', () => {
    const built = buildActivityDetailsPayload(
      EQUIPMENT_REPAIR_ACTIVITY_TYPE,
      {
        ...INITIAL_ACTIVITY_DETAIL_FIELDS,
        equipmentRepair: {
          equipmentName: '  Chlorine Dosing Pump #1  ',
          issueFound: 'Injector clogged',
          actionTaken: 'Disassembled & declogged injector',
          partsUsed: '',
          statusAfterRepair: 'Monitoring',
        },
      },
      EMPTY_METER_CALC,
    );
    assert.deepEqual(built, {
      equipmentName: 'Chlorine Dosing Pump #1',
      statusAfterRepair: 'Monitoring',
      issueFound: 'Injector clogged',
      actionTaken: 'Disassembled & declogged injector',
    });

    const hydrated = hydrateActivityDetailFields(built);
    assert.deepEqual(hydrated.equipmentRepair, {
      equipmentName: 'Chlorine Dosing Pump #1',
      issueFound: 'Injector clogged',
      actionTaken: 'Disassembled & declogged injector',
      partsUsed: '',
      statusAfterRepair: 'Monitoring',
    });

    const fallback = hydrateEquipmentRepairDetails({
      equipmentName: 'Raw Water Pump',
      statusAfterRepair: 'InvalidValue',
    });
    assert.equal(fallback.statusAfterRepair, 'Operational');
  });

  it('formats concise telemetry lines', () => {
    const payload = buildEquipmentRepairPayload({
      equipmentName: 'Chlorine Dosing Pump',
      issueFound: 'Clogged line',
      actionTaken: 'Declogged and primed dosing line',
      partsUsed: '1m PE tubing',
      statusAfterRepair: 'Operational',
    });
    const fakeAct = { details: payload } as unknown as DailyActivityRow;
    const summary = EQUIPMENT_REPAIR_PLUGIN.formatTelemetry?.(fakeAct) ?? describeEquipmentRepair(payload);
    assert.deepEqual(summary, [
      'Equip: Chlorine Dosing Pump',
      'Issue: Clogged line',
      'Declogged and primed dosing line',
      'Parts: 1m PE tubing',
      'Status: Operational',
    ]);
  });
});
