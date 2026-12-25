import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/cron/pressure-missing/route';

type Result = { data: unknown; error: { message: string; code?: string } | null };
let tables: Record<string, Result>;
const inserted: { user_id: string; body: string }[] = [];

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {
        then: (done: (r: Result) => unknown) => Promise.resolve(tables[table]).then(done),
        insert: (row: { user_id: string; body: string }) => { inserted.push(row); return Promise.resolve({ error: null }); },
      };
      for (const m of ['select', 'eq', 'not', 'in', 'order', 'range', 'limit']) query[m] = () => query;
      return query;
    },
  }),
}));
vi.mock('@/lib/supabase/env', () => ({ getSupabaseEnv: () => ({ url: 'https://x.supabase.co' }) }));

const ok = (data: unknown): Result => ({ data, error: null });
const call = (secret = 's') => GET(new Request('http://x', { headers: { authorization: `Bearer ${secret}` } }));

beforeEach(() => {
  vi.stubEnv('CRON_SECRET', 's');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'k');
  inserted.length = 0;
  tables = {
    pm_locations: ok([{ id: 'p1', organization_id: 'o1', name: 'BAR far end', area_code: 'BAR', pressure_min_psi: 7 }]),
    daily_activities: ok([]),
    user_profiles: ok([
      { id: 'boss', role: 'manager', can_approve: false, operator_id: null },
      { id: 'on', role: 'operator', can_approve: false, operator_id: 'op1' },
      { id: 'off', role: 'operator', can_approve: false, operator_id: 'op2' },
    ]),
    schedule_assignments: ok([
      { operator_id: 'op1', shift_type_id: 'day', area_code_id: 'bar' },
      { operator_id: 'op2', shift_type_id: null, area_code_id: 'rest-day' },
    ]),
    area_codes: ok([{ id: 'bar' }]),
    shift_types: ok([]),
  };
});

describe('pressure-missing cron', () => {
  it('tells supervisors and on-duty operators, not those off duty', async () => {
    expect((await call()).status).toBe(200);
    expect(inserted.map((r) => r.user_id)).toEqual(['boss', 'on']);
    expect(inserted[0].body).toContain('BAR far end');
  });

  it('sends nothing when the readings cannot be loaded', async () => {
    tables.daily_activities = { data: null, error: { message: 'timeout' } };
    expect((await call()).status).toBe(500);
    expect(inserted).toEqual([]);
  });

  it('rejects a wrong secret', async () => {
    expect((await call('nope')).status).toBe(401);
  });
});
