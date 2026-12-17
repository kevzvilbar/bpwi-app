import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { persistAccomplishmentReport } from '@/components/reports/accomplishment-api';

const DUP_ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';

/** insert(...).select().single() fails with the 090 duplicate error; select().eq().maybeSingle() returns the existing report. */
function fakeSb(existing: Record<string, unknown> | null) {
  const dupErr = { code: 'P0409', message: 'DUPLICATE_SHIFT_REPORT: a report exists (submitted).', details: DUP_ID };
  return {
    from: () => ({
      insert: () => ({ select: () => ({ single: async () => ({ data: null, error: dupErr }) }) }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: existing, error: null }) }) }),
    }),
  } as unknown as SupabaseClient;
}

describe('persistAccomplishmentReport – one report per shift', () => {
  it('returns the report that already exists instead of failing with a database error', async () => {
    const existing = { id: DUP_ID, status: 'submitted', report_date: '2026-12-01' };
    const res = await persistAccomplishmentReport(fakeSb(existing), {
      editingId: null,
      newReportId: 'new-id',
      payload: { report_date: '2026-12-01' },
    });
    expect(res.data).toBeNull();
    expect(res.duplicateOf).toEqual(existing);
    expect(res.errorMessage).toMatch(/already have a report for this date and shift.*already sent to your head/);
    expect(res.errorMessage).not.toMatch(/P0409|DUPLICATE_SHIFT_REPORT/);
  });

  it('still reports the friendly message when the existing report cannot be read', async () => {
    const res = await persistAccomplishmentReport(fakeSb(null), { editingId: null, newReportId: 'new-id', payload: {} });
    expect(res.duplicateOf).toBeNull();
    expect(res.errorMessage).toMatch(/already have a report/);
  });
});
