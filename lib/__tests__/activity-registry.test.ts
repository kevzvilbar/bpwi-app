import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVITY_CATEGORIES, ACTIVITY_TYPES, computeMeterTestResult } from '../activity-types.ts';
import { ALL_FORM_COLUMNS } from '../accomplishment-form.ts';
import { INITIAL_ACTIVITY_DETAIL_FIELDS } from '../activity-logger-details.ts';
import {
  ACTIVITY_PLUGIN_BY_ID,
  ACTIVITY_PLUGINS,
  buildActivityDetailsFromRegistry,
  formatTelemetryFromRegistry,
  getSpecialPrintDef,
  validateActivityDetails,
  type DailyActivityRow,
} from '../activities/registry.ts';

function makeDummyActivity(activityType: string, details: Record<string, unknown> = {}): DailyActivityRow {
  return {
    id: 'act-reg-1',
    organization_id: 'org-1',
    activity_date: '2026-12-03',
    logged_by: 'u-1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: null,
    area_code_id: null,
    site_or_well: 'Main Plant',
    block_lot: null,
    activity_type: activityType,
    pm_task_id: null,
    status: 'submitted',
    started_at: '2026-12-03T00:00:00.000Z',
    completed_at: '2026-12-03T01:00:00.000Z',
    gps_lat: null,
    gps_lng: null,
    notes: null,
    details,
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    created_at: '2026-12-03T01:00:00.000Z',
    updated_at: '2026-12-03T01:00:00.000Z',
  };
}

describe('activity plugin registry invariants', () => {
  it('registers all 36 unique activity plugins in canonical ACTIVITY_TYPES order', () => {
    assert.equal(ACTIVITY_PLUGINS.length, 36);
    assert.equal(ACTIVITY_PLUGIN_BY_ID.size, 36);
    assert.deepEqual(
      ACTIVITY_PLUGINS.map((p) => p.id),
      ACTIVITY_TYPES.map((t) => t.id),
    );
  });

  it('defines valid category metadata and BPEMS-F-002 column mapping on every plugin', () => {
    const validCategories = new Set(ACTIVITY_CATEGORIES);
    const validColumnIds = new Set(ALL_FORM_COLUMNS.map((c) => c.id));
    for (const plugin of ACTIVITY_PLUGINS) {
      assert.ok(validCategories.has(plugin.category), `${plugin.id} invalid category`);
      assert.ok(plugin.label.trim().length > 0, `${plugin.id} missing label`);
      assert.ok(plugin.shortLabel.trim().length > 0, `${plugin.id} missing shortLabel`);
      assert.ok(plugin.color.startsWith('#'), `${plugin.id} invalid color`);
      if (plugin.formColumn.column_id !== null) {
        assert.ok(validColumnIds.has(plugin.formColumn.column_id), `${plugin.id} unknown column_id`);
      } else {
        assert.ok(plugin.formColumn.others_specify.trim().length > 0, `${plugin.id} missing others_specify`);
      }
    }
  });

  it('builds details and formats telemetry cleanly without throwing for every plugin', () => {
    const emptyCalc = computeMeterTestResult(null, null, null, null);
    for (const plugin of ACTIVITY_PLUGINS) {
      const built = buildActivityDetailsFromRegistry(plugin.id, INITIAL_ACTIVITY_DETAIL_FIELDS, emptyCalc);
      assert.equal(typeof built, 'object');
      const lines = formatTelemetryFromRegistry(makeDummyActivity(plugin.id, built));
      assert.ok(Array.isArray(lines));
    }
  });

  it('dispatches activity-specific validation via validateActivityDetails', () => {
    assert.ok(
      validateActivityDetails({
        activityType: 'chlorine_refill',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        details: INITIAL_ACTIVITY_DETAIL_FIELDS,
      }),
    );
    assert.ok(
      validateActivityDetails({
        activityType: 'chemical_dosing',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        details: INITIAL_ACTIVITY_DETAIL_FIELDS,
      }),
    );
    assert.ok(
      validateActivityDetails({
        activityType: 'bag_filter_replacement',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        details: INITIAL_ACTIVITY_DETAIL_FIELDS,
      }),
    );
    assert.equal(
      validateActivityDetails({
        activityType: 'chemical_dosing',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        details: {
          ...INITIAL_ACTIVITY_DETAIL_FIELDS,
          chemicalDosing: { pacAmount: '2', pacUnit: 'sacks', polymerAmount: '', polymerUnit: 'kg' },
        },
      }),
      null,
    );
    assert.ok(
      validateActivityDetails({
        activityType: 'stock_transfer',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        siteOrWell: 'Pavia Plant',
        details: {
          ...INITIAL_ACTIVITY_DETAIL_FIELDS,
          stockTransfer: {
            destinationSite: 'Pavia Plant',
            items: [{ itemCode: 'CHLORINE_GRAN', quantity: '2', packUnit: 'drum_45kg' }],
            vehicleOrPlate: '',
            driverOrCourier: '',
            referenceNo: '',
          },
        },
      }),
    );
    assert.equal(
      validateActivityDetails({
        activityType: 'stock_transfer',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        siteOrWell: 'Pavia Plant',
        details: {
          ...INITIAL_ACTIVITY_DETAIL_FIELDS,
          stockTransfer: {
            destinationSite: 'Wakeboard Plant',
            items: [{ itemCode: 'CHLORINE_GRAN', quantity: '2', packUnit: 'drum_45kg' }],
            vehicleOrPlate: 'ABC-1234',
            driverOrCourier: 'Juan',
            referenceNo: 'XFER-1',
          },
        },
      }),
      null,
    );
    assert.ok(
      validateActivityDetails({
        activityType: 'backwash',
        startedHHMM: '08:00',
        completedHHMM: '08:00',
        details: INITIAL_ACTIVITY_DETAIL_FIELDS,
      }),
    );
    assert.ok(
      validateActivityDetails({
        activityType: 'reconnection',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        details: { ...INITIAL_ACTIVITY_DETAIL_FIELDS, currentMeterReading: '' },
      }),
    );
    assert.equal(
      validateActivityDetails({
        activityType: 'reconnection',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        details: { ...INITIAL_ACTIVITY_DETAIL_FIELDS, currentMeterReading: '125.4' },
      }),
      null,
    );
    assert.equal(
      validateActivityDetails({
        activityType: 'pump_monitoring',
        startedHHMM: '08:00',
        completedHHMM: '08:30',
        details: INITIAL_ACTIVITY_DETAIL_FIELDS,
      }),
      null,
    );
  });

  it('resolves special print modes exclusively for the 5 specialized reports', () => {
    assert.equal(getSpecialPrintDef('meter_test')?.mode, 'meter_test');
    assert.equal(getSpecialPrintDef('well_pull_out')?.mode, 'well_pull_out');
    assert.equal(getSpecialPrintDef('tank_cleaning')?.mode, 'tank_cleaning');
    assert.equal(getSpecialPrintDef('leak_repair')?.mode, 'leak_volume_loss');
    assert.equal(getSpecialPrintDef('flushing')?.mode, 'flushing_volume');
    assert.equal(getSpecialPrintDef('pump_monitoring'), undefined);
  });
});
