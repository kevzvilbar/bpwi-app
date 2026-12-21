import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatActivityParameterRows,
  humanizeFallbackParameterKey,
  resolveActivityReviewer,
  resolveActivityVerifier,
  type ActivityProfileLookup,
} from '../activity-report-parameters.ts';

const PROFILES = new Map<string, ActivityProfileLookup>([
  ['u-kv', { id: 'u-kv', full_name: 'Kevin Vilbar', job_title: 'Operations Head', role: 'manager' }],
  ['u-blank', { id: 'u-blank', full_name: '   ', job_title: 'Supervisor', role: 'manager' }],
]);

describe('activity-report-parameters', () => {
  it('formats backwash parameters in exact form order even when JSONB keys arrive out of order', () => {
    // Postgres JSONB stores keys sorted by length then alphabetically:
    const postgresOrderedDetails = {
      filterUnit: 'MMF-1',
      waterClarity: 'Clear',
      backwashDurationMin: 75,
      backwashPressureInPsi: 25,
      backwashPressureOutPsi: 18,
      productTurbidityEndNtu: 0.11,
      productTurbidityStartNtu: 0.45,
      gpsAccuracyM: 4,
      gpsSource: 'map_pin',
    };

    const rows = formatActivityParameterRows('backwash', postgresOrderedDetails);
    assert.deepEqual(rows, [
      { key: 'filterUnit', label: 'Filter Unit', value: 'MMF-1' },
      { key: 'backwashDurationMin', label: 'Duration (mins)', value: '75 mins' },
      { key: 'backwashPressureInPsi', label: 'Pressure In — Before Backwash (PSI)', value: '25 PSI' },
      { key: 'backwashPressureOutPsi', label: 'Pressure Out — Before Backwash (PSI)', value: '18 PSI' },
      { key: 'waterClarity', label: 'Discharge Clarity', value: 'Clear' },
      { key: 'productTurbidityStartNtu', label: 'Product Turbidity — Start (NTU)', value: '0.45 NTU' },
      { key: 'productTurbidityEndNtu', label: 'Product Turbidity — End (NTU)', value: '0.11 NTU' },
    ]);

    const meteredRows = formatActivityParameterRows('backwash', {
      backwashVolumeM3: 18.5,
      backwashMeterAfter: 1068.7,
      backwashMeterBefore: 1050.2,
      backwashVolumeMode: 'metered',
      backwashDurationMin: 28,
    });
    assert.deepEqual(meteredRows, [
      { key: 'backwashDurationMin', label: 'Duration (mins)', value: '28 mins' },
      { key: 'backwashVolumeMode', label: 'Water Volume Method', value: 'Water Meter (After − Before)' },
      { key: 'backwashMeterBefore', label: 'Meter Reading — Before Backwash (m³)', value: '1050.2 m³' },
      { key: 'backwashMeterAfter', label: 'Meter Reading — After Backwash (m³)', value: '1068.7 m³' },
      { key: 'backwashVolumeM3', label: 'Total Backwash Water Used (m³)', value: '18.50 m³' },
    ]);

    const orificeRows = formatActivityParameterRows('backwash', {
      backwashEstimatedFlowLps: 16.94,
      backwashVolumeM3: 30.5,
      backwashDischargeCoeff: 0.6,
      backwashOrificePressurePsi: 15,
      backwashPipeDiameterMm: 50,
      backwashVolumeMode: 'orifice',
      backwashDurationMin: 30,
    });
    assert.deepEqual(orificeRows, [
      { key: 'backwashDurationMin', label: 'Duration (mins)', value: '30 mins' },
      { key: 'backwashVolumeMode', label: 'Water Volume Method', value: 'Calculated — Pipe & Pressure (Orifice)' },
      { key: 'backwashPipeDiameterMm', label: 'Backwash Pipe / Drain Diameter (mm)', value: '50 mm' },
      { key: 'backwashOrificePressurePsi', label: 'Pressure During Backwash (PSI)', value: '15 PSI' },
      { key: 'backwashDischargeCoeff', label: 'Discharge Coefficient (μ)', value: '0.6' },
      { key: 'backwashEstimatedFlowLps', label: 'Computed Backwash Flow Rate (LPS)', value: '16.94 LPS' },
      {
        key: 'backwashVolumeM3',
        label: 'Total Backwash Water Used (m³)',
        value: '30.50 m³ (Est. via Orifice Calc)',
      },
    ]);

    const bucketRows = formatActivityParameterRows('backwash', {
      backwashVolumeM3: 3.6,
      backwashEstimatedFlowLps: 2,
      backwashFillSeconds: 10,
      backwashContainerLiters: 20,
      backwashVolumeMode: 'bucket_test',
      backwashDurationMin: 30,
    });
    assert.deepEqual(bucketRows, [
      { key: 'backwashDurationMin', label: 'Duration (mins)', value: '30 mins' },
      { key: 'backwashVolumeMode', label: 'Water Volume Method', value: 'Calculated — Bucket / Drum Fill Test' },
      { key: 'backwashContainerLiters', label: 'Test Container Volume (L)', value: '20 L' },
      { key: 'backwashFillSeconds', label: 'Time to Fill Container (sec)', value: '10 sec' },
      { key: 'backwashEstimatedFlowLps', label: 'Computed Backwash Flow Rate (LPS)', value: '2 LPS' },
      {
        key: 'backwashVolumeM3',
        label: 'Total Backwash Water Used (m³)',
        value: '3.60 m³ (Est. via Bucket Test)',
      },
    ]);
  });

  it('formats pump_monitoring, water_sampling, thermal_scanning, water_level_monitoring, and low_pressure with form labels', () => {
    assert.deepEqual(
      formatActivityParameterRows('pump_monitoring', {
        chlorineResidual: 0.8,
        totalizerReading: 1234.5,
        pressurePsi: 42,
        flowLps: 15,
      }),
      [
        { key: 'pressurePsi', label: 'Pressure (PSI)', value: '42 PSI' },
        { key: 'flowLps', label: 'Flow (LPS)', value: '15 LPS' },
        { key: 'totalizerReading', label: 'Cumulative meter reading', value: '1234.5 m³' },
        { key: 'chlorineResidual', label: 'Chlorine Res. (mg/L)', value: '0.8 mg/L' },
      ],
    );

    assert.deepEqual(
      formatActivityParameterRows('pump_monitoring', {
        pressurePsi: 58,
        vfdRawPumpFreqHz: 46.5,
        vfdBoosterClarifierMmfFreqHz: 50,
        vfdDistributionPumpFreqHz: 48.2,
      }),
      [
        { key: 'pressurePsi', label: 'Pressure (PSI)', value: '58 PSI' },
        { key: 'vfdRawPumpFreqHz', label: 'Raw Pump Set Freq. (Hz)', value: '46.5 Hz' },
        { key: 'vfdBoosterClarifierMmfFreqHz', label: 'Booster Clarifier→MMF Set Freq. (Hz)', value: '50 Hz' },
        { key: 'vfdDistributionPumpFreqHz', label: 'Distribution Pump Set Freq. (Hz)', value: '48.2 Hz' },
      ],
    );

    assert.deepEqual(
      formatActivityParameterRows('water_sampling', {
        phLevel: 7.2,
        turbidityNtu: 0.35,
        samplePoint: 'Endline Blk 5',
        chlorineResidual: 0.55,
      }),
      [
        { key: 'samplePoint', label: 'Sample Point', value: 'Endline Blk 5' },
        { key: 'chlorineResidual', label: 'Free Cl₂ (mg/L)', value: '0.55 mg/L' },
        { key: 'turbidityNtu', label: 'Turbidity (NTU)', value: '0.35 NTU' },
        { key: 'phLevel', label: 'pH Level', value: '7.2' },
      ],
    );

    assert.deepEqual(
      formatActivityParameterRows('thermal_scanning', {
        hotspotFound: 'Yes',
        maxTempC: 68.4,
        scannedEquipment: 'VFD Panel 2',
      }),
      [
        { key: 'scannedEquipment', label: 'Scanned Equipment', value: 'VFD Panel 2' },
        { key: 'maxTempC', label: 'Max Temp (°C)', value: '68.4 °C' },
        { key: 'hotspotFound', label: 'Hotspot Detected?', value: 'Yes' },
      ],
    );

    assert.deepEqual(
      formatActivityParameterRows('water_level_monitoring', {
        drawdownMeters: 6.5,
        pwlMeters: 19,
        swlMeters: 12.5,
      }),
      [
        { key: 'swlMeters', label: 'Static Water Level — SWL (m)', value: '12.5 m' },
        { key: 'pwlMeters', label: 'Pumping Water Level — PWL (m)', value: '19 m' },
        { key: 'drawdownMeters', label: 'Drawdown (m)', value: '6.5 m' },
      ],
    );

    assert.deepEqual(
      formatActivityParameterRows('low_pressure', {
        pressurePsi: 11.5,
        accountName: 'Juan Dela Cruz',
        accountNumber: '001002003004',
      }),
      [
        { key: 'accountNumber', label: 'Account #', value: '001002003004' },
        { key: 'accountName', label: 'Account Name', value: 'Juan Dela Cruz' },
        { key: 'pressurePsi', label: 'Observed Line Pressure (PSI)', value: '11.5 PSI' },
      ],
    );
  });

  it('formats meter, leak, valve, flushing, tankering, fuel, chlorine_refill, tank_cleaning, and well_pull_out', () => {
    const meterRows = formatActivityParameterRows('meter_replacement', {
      newMeterReading: 0,
      newMeterSerial: 'NEW-99',
      oldMeterReading: 412,
      oldMeterSerial: 'OLD-12',
      needsDeclogging: 'Yes',
      isMeterRunning: 'No',
      accountName: 'Maria Santos',
      accountNumber: '001002003005',
    });
    assert.equal(meterRows[0]?.label, 'Account #');
    assert.equal(meterRows.find((r) => r.key === 'oldMeterReading')?.value, '412 m³');
    assert.equal(meterRows.find((r) => r.key === 'newMeterReading')?.value, '0 m³');

    assert.deepEqual(
      formatActivityParameterRows('reconnection', {
        reconnectionReading: 124.5,
        accountName: 'Juan Dela Cruz',
        accountNumber: '001002003004',
      }),
      [
        { key: 'accountNumber', label: 'Account #', value: '001002003004' },
        { key: 'accountName', label: 'Account Name', value: 'Juan Dela Cruz' },
        {
          key: 'reconnectionReading',
          label: 'Current Meter Reading Upon Reconnection (m³)',
          value: '124.5 m³',
        },
      ],
    );

    assert.deepEqual(
      formatActivityParameterRows('disconnection', {
        disconnectionReading: 0,
        accountName: 'Maria Santos',
        accountNumber: '001002003005',
      }),
      [
        { key: 'accountNumber', label: 'Account #', value: '001002003005' },
        { key: 'accountName', label: 'Account Name', value: 'Maria Santos' },
        {
          key: 'disconnectionReading',
          label: 'Meter Reading Upon Disconnection (m³)',
          value: '0 m³',
        },
      ],
    );

    const valveRows = formatActivityParameterRows('valve_replacement', {
      usedMaterials: [{ item: 'Gate Valve 50mm', qty: 1, unit: 'set' }],
      leakType: 'Broken spindle',
      pipeSize: '50mm GI',
    });
    assert.deepEqual(valveRows, [
      { key: 'pipeSize', label: 'Valve / Pipe Size & Spec', value: '50mm GI' },
      { key: 'leakType', label: 'Replacement Cause / Action', value: 'Broken spindle' },
      { key: 'usedMaterials', label: 'Materials Used', value: 'Gate Valve 50mm (1 set)' },
    ]);

    const tankerRows = formatActivityParameterRows('tankering', {
      haulingCycles: [{ sourceLocation: 'Pavia WTP', deliveryLocation: 'PR2 Cistern', volumeM3: '10' }],
      driverName: 'Exo John Rogador',
      plateNumber: 'ABC-123',
      vehicleType: 'Water Tanker',
    });
    assert.equal(tankerRows[3]?.label, 'Hauling Trip Cycles');
    assert.equal(tankerRows[3]?.value, 'Pavia WTP → PR2 Cistern (10 m³)');

    const fuelRows = formatActivityParameterRows('vehicle_fueling', {
      totalCostPhp: 2100,
      receiptNumber: 'OR-445',
      supplierStation: 'Petron Pavia',
      odometerKm: 54321,
      litersAdded: 35,
      fuelType: 'Diesel',
      driverName: 'Driver A',
      plateNumber: 'XYZ-111',
      vehicleType: 'L300',
    });
    assert.equal(fuelRows.find((r) => r.key === 'litersAdded')?.label, 'Liters Added (L)');
    assert.equal(fuelRows.find((r) => r.key === 'totalCostPhp')?.value, 'Php 2100');

    const chlorineRows = formatActivityParameterRows('chlorine_refill', {
      chemicalType: 'Calcium Hypochlorite 70% (granules)',
      drumLevelUnit: 'L',
      drumLevelBefore: 20,
      drumLevelAfter: 60,
      amountAdded: 2.5,
      amountUnit: 'kg',
      pumpStrokePct: 50,
    });
    assert.ok(chlorineRows.some((r) => r.label === 'Chlorine added' && r.value === '2.5 kg'));

    const tcRows = formatActivityParameterRows('tank_cleaning', {
      sanitaryClearance: 'CLEARED',
      tankCleaning: {
        tankId: 'Tank 1',
        tankType: 'Ground Reservoir',
        tankCapacity: '100',
        tankCapacityUnit: 'm³',
        scopeSystemIsolation: true,
        scopeBypassEngaged: false,
        chlorinePost: '0.8',
      },
    });
    assert.ok(tcRows.some((r) => r.label === 'Tank Capacity' && r.value === '100 m³'));
    assert.ok(tcRows.some((r) => r.label === 'Free Cl₂ — Post (mg/L)' && r.value === '0.8 mg/L'));
    assert.ok(!tcRows.some((r) => r.value.startsWith('{')));

    const wpRows = formatActivityParameterRows('well_pull_out', {
      wellPullout: {
        pulledPumpBrand: 'SHAKTI',
        afterInstallFlowrateLps: '7.2',
        afterInstallIrL1: '29.5',
        afterInstallIrL2: '30.1',
        afterInstallIrL3: '32.33',
        reasonOfPullout: 'High ampere',
      },
    });
    assert.ok(wpRows.some((r) => r.label === 'Pulled Pump Brand' && r.value === 'SHAKTI'));
    assert.ok(
      wpRows.some(
        (r) =>
          r.label === 'Post-Install Insulation Resistance' &&
          r.value === 'L1: 29.5 MΩ · L2: 30.1 MΩ · L3: 32.33 MΩ',
      ),
    );
  });

  it('humanizes unknown fallback keys cleanly with unit acronyms', () => {
    assert.equal(humanizeFallbackParameterKey('backwashPressureInPsi'), 'Backwash Pressure In PSI');
    assert.equal(humanizeFallbackParameterKey('productTurbidityStartNtu'), 'Product Turbidity Start NTU');
    assert.equal(humanizeFallbackParameterKey('maxTempC'), 'Max Temp °C');
  });

  it('resolves verifier ONLY for verified status and reviewer for verified/flagged status', () => {
    assert.deepEqual(
      resolveActivityVerifier(
        { status: 'verified', verified_by: 'u-kv', verified_at: '2026-12-01T00:05:00Z' },
        PROFILES,
      ),
      { name: 'Kevin Vilbar', title: 'Operations Head', reviewedAt: '2026-12-01T00:05:00Z' },
    );

    assert.equal(
      resolveActivityVerifier(
        { status: 'flagged', verified_by: 'u-kv', verified_at: '2026-12-01T00:05:00Z' },
        PROFILES,
      ),
      null,
    );
    assert.equal(
      resolveActivityVerifier(
        { status: 'submitted', verified_by: 'u-kv', verified_at: '2026-12-01T00:05:00Z' },
        PROFILES,
      ),
      null,
    );
    assert.equal(
      resolveActivityVerifier(
        { status: 'verified', verified_by: 'u-blank', verified_at: '2026-12-01T00:05:00Z' },
        PROFILES,
      ),
      null,
    );

    assert.deepEqual(
      resolveActivityReviewer(
        { status: 'flagged', verified_by: 'u-kv', verified_at: '2026-12-01T00:05:00Z' },
        PROFILES,
      ),
      { action: 'flagged', name: 'Kevin Vilbar', title: 'Operations Head', reviewedAt: '2026-12-01T00:05:00Z' },
    );
  });
});
