import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TECHNICAL_COLUMNS,
  PROJECT_COLUMNS,
  mapActivityToFormColumn,
  parseLocationParts,
  formatManilaTime12,
  buildActivityRemarks,
  activityToAccomplishmentEntry,
  buildEmployeeAccomplishmentEntries,
} from '../accomplishment-form.ts';
import type { DailyActivityRow } from '../activity-types.ts';

describe('BPEMS-F-002 accomplishment form mapping', () => {
  it('defines the exact 7 TECHNICAL and 7 PROJECT columns', () => {
    assert.deepEqual(
      TECHNICAL_COLUMNS.map((c) => c.label),
      ['LEAK REPAIR', 'LEAK DETECTION', 'P&M PULL-OUT', 'TANK CLEANING', 'FLUSHING', 'METER INSTALLATION', 'P&M TESTING'],
    );
    assert.deepEqual(
      PROJECT_COLUMNS.map((c) => c.label),
      ['DISC', 'REC', 'PS MON', 'WQ INSP', 'NW INSP', 'LP INSP', 'METER TEST'],
    );
  });

  it('maps activity types to exact BPEMS-F-002 columns or OTHERS (SPECIFY)', () => {
    assert.deepEqual(mapActivityToFormColumn('flushing'), { column_id: 'flushing', others_specify: '' });
    assert.deepEqual(mapActivityToFormColumn('leak_repair'), { column_id: 'leak_repair', others_specify: '' });
    assert.deepEqual(mapActivityToFormColumn('well_pull_out'), { column_id: 'pm_pull_out', others_specify: '' });
    assert.deepEqual(mapActivityToFormColumn('water_sampling'), { column_id: 'wq_insp', others_specify: '' });
    assert.deepEqual(mapActivityToFormColumn('water_level_monitoring'), { column_id: null, others_specify: 'W.M' });
    assert.deepEqual(mapActivityToFormColumn('reconnection'), { column_id: 'rec', others_specify: '' });
    assert.deepEqual(mapActivityToFormColumn('disconnection'), { column_id: 'disc', others_specify: '' });
    assert.deepEqual(mapActivityToFormColumn('chemical_dosing'), { column_id: null, others_specify: 'PAC/POLY' });

    const chemRemarks = buildActivityRemarks({
      activity_type: 'chemical_dosing',
      site_or_well: 'Pavia Plant',
      details: { pacAmount: 2, pacUnit: 'sacks', pacKg: 50, polymerAmount: 25, polymerUnit: 'kg', polymerKg: 25 },
      notes: 'Morning dosing',
    } as never);
    assert.match(chemRemarks, /Poly Aluminum Chloride \(PAC\): 50 kg \(2 sacks\)/);
    assert.match(chemRemarks, /Polymer \(Cationic\): 25 kg \(1 sack\)/);
    assert.match(chemRemarks, /Morning dosing/);

    assert.deepEqual(mapActivityToFormColumn('stock_transfer'), { column_id: null, others_specify: 'STOCK XFER' });
    const xferRemarks = buildActivityRemarks({
      activity_type: 'stock_transfer',
      site_or_well: 'Pavia Plant',
      details: {
        destinationSite: 'Wakeboard Plant',
        items: [{ itemCode: 'CHLORINE_GRAN', quantity: 2, packUnit: 'drum_45kg', baseQty: 90, baseUnit: 'kg' }],
        referenceNo: 'XFER-11',
      },
      notes: 'Emergency stock transfer',
    } as never);
    assert.match(xferRemarks, /Route: Pavia Plant → Wakeboard Plant/);
    assert.match(xferRemarks, /Chlorine Granules: 90 kg \(2 × 45 kg drums\)/);
    assert.match(xferRemarks, /DR \/ Transfer Slip: XFER-11/);
    assert.match(xferRemarks, /Emergency stock transfer/);
  });

  it('includes reconnection and disconnection readings in BPEMS-F-002 remarks', () => {
    const reconnRemarks = buildActivityRemarks({
      activity_type: 'reconnection',
      site_or_well: 'Phase 1 Blk 2 Lot 3',
      details: { reconnectionReading: 124.5 },
      notes: null,
    } as never);
    assert.match(reconnRemarks, /Reading Upon Reconnection: 124\.5 m³/);

    const disconnRemarks = buildActivityRemarks({
      activity_type: 'disconnection',
      site_or_well: 'Phase 1 Blk 2 Lot 4',
      details: { disconnectionReading: 89 },
      notes: null,
    } as never);
    assert.match(disconnRemarks, /Reading Upon Disconnection: 89 m³/);
  });

  it('parses PH, Village, Site, BLK, and LOT from free-text block_lot', () => {
    assert.deepEqual(parseLocationParts('Ph 2 Blk 14 Lot 8'), { ph: '2', blk: '14', lot: '8' });
    assert.deepEqual(parseLocationParts('Block 004 Lot 012'), { ph: '', blk: '004', lot: '012' });
    assert.deepEqual(parseLocationParts('Village 3 Blk 2 Lot 5'), { ph: 'V3', blk: '2', lot: '5' });
    assert.deepEqual(parseLocationParts('Site 4 Blk 1 Lot 9'), { ph: 'S4', blk: '1', lot: '9' });
  });

  it('formats ISO timestamps into Manila 12-hour time', () => {
    assert.equal(formatManilaTime12('2026-08-24T07:10:00Z'), '3:10 PM');
  });

  it('converts a DailyActivityRow into an AccomplishmentEntry with readings in remarks', () => {
    const act: DailyActivityRow = {
      id: 'a1',
      organization_id: 'o1',
      activity_date: '2026-08-24',
      logged_by: 'u1',
      lead_operator_id: null,
      crew_operator_ids: [],
      shift_type_id: null,
      area_code_id: null,
      site_or_well: 'Well 5 Sta. Barbara',
      block_lot: 'Ph 1 Blk 2 Lot 3',
      activity_type: 'flushing',
      pm_task_id: null,
      job_order_id: null,
      status: 'submitted',
      started_at: '2026-08-24T08:36:00Z',
      completed_at: '2026-08-24T08:40:00Z',
      gps_lat: null,
      gps_lng: null,
      notes: 'Flowmeter reading before flushing - 099097',
      details: { pressure_psi: 42 },
      photo_urls: [],
      photo_storage_paths: [],
      photos_expires_at: null,
      photos_purged_at: null,
      signature_data: null,
      verified_by: null,
      verified_at: null,
      review_note: null,
      created_at: '2026-08-24T08:40:00Z',
      updated_at: '2026-08-24T08:40:00Z',
    };

    const entry = activityToAccomplishmentEntry(act);
    assert.equal(entry.column_id, 'flushing');
    assert.equal(entry.location_project, 'Well 5 Sta. Barbara');
    assert.equal(entry.location_ph, '1');
    assert.equal(entry.location_blk, '2');
    assert.equal(entry.location_lot, '3');
    assert.equal(entry.time_started, '4:36 PM');
    assert.equal(entry.time_finished, '4:40 PM');
    assert.match(entry.remarks, /PG: 42 PSI/);
    assert.match(entry.remarks, /099097/);
  });

  it('builds chronological employee entries from both Lead and Crew logs while excluding samples and other employees', () => {
    const base: DailyActivityRow = {
      id: 'a0',
      organization_id: 'o1',
      activity_date: '2026-12-02',
      logged_by: 'u1',
      lead_operator_id: null,
      crew_operator_ids: [],
      shift_type_id: null,
      area_code_id: 'area-pl',
      site_or_well: null,
      block_lot: null,
      activity_type: 'pump_monitoring',
      pm_task_id: null,
      job_order_id: null,
      status: 'verified',
      started_at: '2026-12-02T01:00:00Z',
      completed_at: '2026-12-02T02:00:00Z',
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
      created_at: '2026-12-02T02:00:00Z',
      updated_at: '2026-12-02T02:00:00Z',
    };

    const rows: DailyActivityRow[] = [
      {
        ...base,
        id: 'crew-later',
        lead_operator_id: 'op-other',
        crew_operator_ids: ['op-jp'],
        activity_type: 'flushing',
        site_or_well: 'BAR Phase 2',
        started_at: '2026-12-02T05:00:00Z',
        completed_at: '2026-12-02T06:00:00Z',
      },
      {
        ...base,
        id: 'lead-earlier',
        lead_operator_id: 'op-jp',
        crew_operator_ids: [],
        activity_type: 'backwash',
        site_or_well: 'Pavia Plant',
        started_at: '2026-12-02T01:00:00Z',
        completed_at: '2026-12-02T02:00:00Z',
      },
      {
        ...base,
        id: 'sample-ignored',
        lead_operator_id: 'op-jp',
        is_sample: true,
        site_or_well: 'Sample Site',
      },
      {
        ...base,
        id: 'other-op-ignored',
        lead_operator_id: 'op-other',
        crew_operator_ids: ['op-third'],
        site_or_well: 'Other Site',
      },
    ];

    const areaMap = new Map([['area-pl', 'PL']]);
    const entries = buildEmployeeAccomplishmentEntries(rows, 'op-jp', areaMap);
    assert.equal(entries.length, 2);
    assert.equal(entries[0].source_activity_id, 'lead-earlier');
    assert.equal(entries[0].location_project, 'Pavia Plant');
    assert.equal(entries[1].source_activity_id, 'crew-later');
    assert.equal(entries[1].column_id, 'flushing');
    assert.equal(entries[1].location_project, 'BAR Phase 2');
  });
});
