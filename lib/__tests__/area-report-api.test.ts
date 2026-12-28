import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolvePeriod, previousPeriod } from '../area-report.ts';
import { fetchAreaReportBundle } from '../area-report-api.ts';

function fakeClient(opts?: { missingPavia?: boolean }): () => SupabaseClient {
  const tables: Record<string, unknown[]> = {
    daily_activities: [{ id: 'a1', activity_date: '2026-12-15', activity_type: 'backwash', status: 'verified', site_or_well: 'Pavia Plant', details: {} }],
    job_orders: [{ id: 'j1', site_or_well: 'BAR Well 1', account_number: null, status: 'pending', deadline: '2026-12-20', created_at: '2026-12-15T01:00:00Z', completed_at: null }],
    pm_tasks: [{ id: 'p1', locations: ['BAR Well 1'], scheduled_date: '2026-12-15', status: 'done' }],
    incident_reports: [{ id: 'i1', status: 'noted', site_or_well: 'Pavia Plant', location: 'Pavia Plant', incident_date: '2026-12-15' }],
    pm_locations: [{ id: 'loc-1', name: 'Pavia Plant', area_code: null, site_type: 'plant', is_active: true }],
    pavia_plant_daily_readings: [{ id: 'r1', reading_date: '2026-12-15', reading_time: '08:00:00', power_meter_kwh: 100, intake_raw_m3: 200, pre_mmf_m3: 190, post_bf_product_m3: 180, distribution_m3: 180, free_water_m3: 0 }],
    pavia_plant_config: [{ organization_id: 'org-1', power_meter_multiplier: 10 }],
    pavia_plant_cost_rates: [{ id: 'cr1', effective_date: '2026-12-01', power_rate_per_kwh: 11, power_meter_multiplier: 10 }],
    consumable_items: [{ id: 'c1', code: 'PAC', unit_cost: 42.5 }],
  };

  const client = {
    from(table: string) {
      const makeChain = () => {
        const res =
          opts?.missingPavia && table.startsWith('pavia_plant_')
            ? { data: null, error: { code: '42P01', message: `relation "${table}" does not exist` } }
            : { data: tables[table] ?? [], error: null };
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          or: (filter: string) => { assert.match(filter, /activity_type.eq.facility_outage/); return chain; },
          neq: () => chain,
          gte: () => chain,
          lte: () => chain,
          lt: () => chain,
          gt: () => chain,
          order: () => chain,
          limit: () => Promise.resolve(res),
          range: () => Promise.resolve(res),
          then: (resolve: (v: unknown) => void) => Promise.resolve(res).then(resolve),
        };
        return chain;
      };
      return makeChain();
    },
  } as unknown as SupabaseClient;

  return () => client;
}

describe('fetchAreaReportBundle', () => {
  const cur = resolvePeriod('week', '2026-12-16');
  const prev = previousPeriod(cur);

  it('loads operations, catalog, Pavia readings, rates, and inventory unit costs when enabled', async () => {
    const bundle = await fetchAreaReportBundle(fakeClient(), {
      orgId: 'org-1',
      currentPeriod: cur,
      previousPeriod: prev,
      includePavia: true,
      includeCosts: true,
    });
    assert.equal(bundle.error, null);
    assert.equal(bundle.data.activities.length, 1);
    assert.equal(bundle.data.jobOrders.length, 1);
    assert.equal(bundle.data.pmTasks.length, 1);
    assert.equal(bundle.data.incidents.length, 1);
    assert.equal(bundle.catalog.length, 1);
    assert.equal(bundle.readings.length, 1);
    assert.equal(bundle.plantConfig.power_meter_multiplier, 10);
    assert.equal(bundle.costRates.length, 1);
    assert.equal(bundle.inventoryUnitCosts.get('PAC'), 42.5);
  });

  it('skips costs and degrades gracefully if optional Pavia tables do not exist', async () => {
    const bundle = await fetchAreaReportBundle(fakeClient({ missingPavia: true }), {
      orgId: 'org-1',
      currentPeriod: cur,
      previousPeriod: prev,
      includePavia: true,
      includeCosts: false,
    });
    assert.equal(bundle.error, null);
    assert.deepEqual(bundle.readings, []);
    assert.deepEqual(bundle.costRates, []);
    assert.equal(bundle.inventoryUnitCosts.size, 0);
  });
});
