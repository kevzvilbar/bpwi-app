import assert from 'node:assert/strict';
import { setAuthUid, type SqlIntegrationContext } from './context.ts';

type PgErr = { code?: string; message?: string; detail?: string };

/** 090: one accomplishment report per person, per date, per shift. */
export async function runOneAccomplishmentReportPerShift(ctx: SqlIntegrationContext) {
  const { db, adminId, mgr1Id, mgrApproverId, orgId } = ctx;
  await setAuthUid(db, null);

  const insert = (user: string, date: string, shift: string | null, status = 'draft', sample = false) =>
    db.query<{ id: string }>(
      `insert into accomplishment_reports (organization_id, report_date, shift_type_id, submitted_by, assigned_head_id, status, is_sample)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [orgId, date, shift, user, mgrApproverId, status, sample],
    );
  const duplicateError = async (p: Promise<unknown>): Promise<PgErr> => {
    try {
      await p;
    } catch (e) {
      return e as PgErr;
    }
    assert.fail('expected the one-report-per-shift guard to reject this');
  };

  const shiftRes = await db.query<{ id: string }>(
    `insert into shift_types (organization_id, code, duration_hours) values ($1, 'G-1', 8), ($1, 'G-2', 8) returning id`,
    [orgId],
  );
  const [s1, s2] = shiftRes.rows.map((r) => r.id);

  // Same person, date and shift (no shift): the second one is refused and points at the first.
  const first = (await insert(adminId, '2026-12-01', null)).rows[0].id;
  const dup = await duplicateError(insert(adminId, '2026-12-01', null));
  assert.equal(dup.code, 'P0409');
  assert.match(dup.message ?? '', /DUPLICATE_SHIFT_REPORT/);
  assert.equal(dup.detail, first);

  // A returned or submitted report still blocks (it is edited, not re-created).
  await db.query(`update accomplishment_reports set status = 'returned' where id = $1`, [first]);
  assert.equal((await duplicateError(insert(adminId, '2026-12-01', null, 'submitted'))).code, 'P0409');

  // Different date, different shift, different person and sample-vs-real are all fine.
  await insert(adminId, '2026-12-02', null);
  const withShift = (await insert(adminId, '2026-12-01', s1)).rows[0].id;
  await insert(adminId, '2026-12-01', s2);
  await insert(mgr1Id, '2026-12-01', null);
  await insert(adminId, '2026-12-01', null, 'draft', true);

  // The same shift again is refused; so is moving a report onto a date + shift that is taken.
  assert.equal((await duplicateError(insert(adminId, '2026-12-01', s1))).code, 'P0409');
  const moved = await duplicateError(db.query(`update accomplishment_reports set shift_type_id = null where id = $1`, [withShift]));
  assert.equal(moved.code, 'P0409');

  // Editing a report without changing who/when/which shift is never blocked.
  await db.query(`update accomplishment_reports set summary_notes = 'edited', status = 'submitted' where id = $1`, [first]);

  // Duplicates that already exist stay editable (the guard is a trigger, not a unique index).
  await db.exec('alter table accomplishment_reports disable trigger trg_guard_accomplishment_report_one_per_shift');
  const legacy = (await insert(adminId, '2026-12-01', null)).rows[0].id;
  await db.exec('alter table accomplishment_reports enable trigger trg_guard_accomplishment_report_one_per_shift');
  await db.query(`update accomplishment_reports set summary_notes = 'legacy duplicate edit' where id = $1`, [legacy]);

  const probe = await db.query<{ ok: boolean }>(
    `select exists (select 1 from pg_trigger where tgname = 'trg_guard_accomplishment_report_one_per_shift') as ok`,
  );
  assert.equal(probe.rows[0].ok, true);
}
