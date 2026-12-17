import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  duplicateShiftReportId,
  duplicateShiftReportMessage,
  isDuplicateShiftReportError,
  isEditableReportStatus,
} from '../accomplishment-duplicate.ts';
import { resolveReportInsertConflict } from '../offline-sync-report-conflict.ts';

const DUP_ID = '3f2b8c1e-5d4a-4e7b-9a60-1c2d3e4f5a6b';
const dupErr = { code: 'P0409', message: 'DUPLICATE_SHIFT_REPORT: a report exists (draft).', details: DUP_ID };

function fakeSb(existing: Record<string, unknown> | null) {
  const picked: string[] = [];
  const sb = {
    from: () => ({
      select: () => ({
        eq: (_c: string, id: string) => {
          picked.push(id);
          return { maybeSingle: async () => ({ data: existing, error: null }) };
        },
      }),
    }),
  } as unknown as SupabaseClient;
  return { sb, picked };
}

describe('duplicate shift report helpers', () => {
  it('recognises the database error and the id it reports', () => {
    assert.equal(isDuplicateShiftReportError(dupErr), true);
    assert.equal(isDuplicateShiftReportError({ message: 'x DUPLICATE_SHIFT_REPORT y' }), true);
    assert.equal(isDuplicateShiftReportError({ code: '23505', message: 'dup key' }), false);
    assert.equal(isDuplicateShiftReportError(null), false);
    assert.equal(duplicateShiftReportId(dupErr), DUP_ID);
    assert.equal(duplicateShiftReportId({ details: null }), null);
  });

  it('only drafts and returned reports are editable and the message says what to do', () => {
    assert.equal(isEditableReportStatus('draft'), true);
    assert.equal(isEditableReportStatus('returned'), true);
    assert.equal(isEditableReportStatus('submitted'), false);
    assert.equal(isEditableReportStatus('checked'), false);
    assert.match(duplicateShiftReportMessage('submitted'), /already sent to your head.*review it/);
    assert.match(duplicateShiftReportMessage('returned'), /returned to you.*update and resend/);
  });
});

describe('resolveReportInsertConflict', () => {
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const ctx = {
    cols: 'id, status',
    update: async (id: string, patch: Record<string, unknown>) => {
      updates.push({ id, patch });
      return { id, status: 'submitted', ...patch };
    },
  };

  it('treats a lost-response retry (23505) as already saved', async () => {
    const { sb, picked } = fakeSb({ id: 'mine', status: 'submitted' });
    const row = await resolveReportInsertConflict(sb, { code: '23505', message: 'dup key' }, { id: 'mine' }, ctx);
    assert.equal(row.id, 'mine');
    assert.deepEqual(picked, ['mine']);
  });

  it('merges a queued report into an existing draft or returned report', async () => {
    updates.length = 0;
    const { sb } = fakeSb({ id: DUP_ID, status: 'returned' });
    const row = await resolveReportInsertConflict(sb, dupErr, { id: 'queued', summary_notes: 'late' }, ctx);
    assert.equal(row.id, DUP_ID);
    assert.deepEqual(updates, [{ id: DUP_ID, patch: { summary_notes: 'late' } }]);
  });

  it('keeps a report that was already sent or checked and drops the queued copy', async () => {
    updates.length = 0;
    const { sb } = fakeSb({ id: DUP_ID, status: 'checked' });
    const row = await resolveReportInsertConflict(sb, dupErr, { id: 'queued' }, ctx);
    assert.equal(row.status, 'checked');
    assert.equal(updates.length, 0);
  });

  it('rethrows anything else so the item stays queued', async () => {
    const { sb } = fakeSb(null);
    await assert.rejects(() => resolveReportInsertConflict(sb, { code: '57014', message: 'timeout' }, { id: 'x' }, ctx), /timeout/);
    await assert.rejects(() => resolveReportInsertConflict(sb, dupErr, { id: 'x' }, ctx), /DUPLICATE_SHIFT_REPORT/);
  });
});
