import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  duplicateInfo,
  duplicateReportIds,
  findDuplicateTwins,
  pickReportToKeep,
  type DuplicateCheckRow,
} from '../accomplishment-duplicate-detect.ts';

let n = 0;
function row(over: Partial<DuplicateCheckRow> = {}): DuplicateCheckRow {
  n += 1;
  return {
    id: `r${n}`,
    report_date: '2026-12-01',
    shift_type_id: 's1',
    submitted_by: 'u1',
    operator_id: 'op1',
    is_sample: false,
    status: 'draft',
    entries: [],
    created_at: `2026-12-01T0${n % 9}:00:00Z`,
    ...over,
  };
}

describe('duplicate accomplishment reports', () => {
  it('matches the same person, date, shift and sample flag only', () => {
    const a = row();
    const twin = row();
    const otherDay = row({ report_date: '2026-12-02' });
    const otherShift = row({ shift_type_id: 's2' });
    const otherPerson = row({ submitted_by: 'u2', operator_id: 'op2' });
    const sample = row({ is_sample: true });
    assert.deepEqual(findDuplicateTwins(a, [a, twin, otherDay, otherShift, otherPerson, sample]).map((r) => r.id), [twin.id]);
  });

  it('matches by operator record when the submitting user differs', () => {
    const a = row();
    const byOperator = row({ submitted_by: 'admin-proxy' });
    assert.equal(findDuplicateTwins(a, [a, byOperator]).length, 1);
  });

  it('keeps the most advanced copy: checked, then more rows, then the earlier one', () => {
    const draft = row({ entries: [1, 2, 3] });
    const checked = row({ status: 'checked', entries: [1] });
    assert.equal(pickReportToKeep([draft, checked])?.id, checked.id);

    const few = row({ status: 'submitted', entries: [1] });
    const many = row({ status: 'submitted', entries: [1, 2, 3] });
    assert.equal(pickReportToKeep([few, many])?.id, many.id);

    const early = row({ status: 'submitted', entries: [1], created_at: '2026-12-01T01:00:00Z' });
    const late = row({ status: 'submitted', entries: [1], created_at: '2026-12-01T05:00:00Z' });
    assert.equal(pickReportToKeep([late, early])?.id, early.id);
  });

  it('says which copy is the extra one, and null when there is none', () => {
    const keep = row({ status: 'submitted', entries: [1, 2] });
    const extra = row({ status: 'draft', entries: [] });
    assert.equal(duplicateInfo(extra, [keep, extra])?.isSuggestedDelete, true);
    assert.equal(duplicateInfo(keep, [keep, extra])?.isSuggestedDelete, false);
    assert.equal(duplicateInfo(keep, [keep]), null);
  });

  it('lists every report that has a duplicate', () => {
    const a = row();
    const b = row();
    const lone = row({ report_date: '2026-12-09' });
    assert.deepEqual([...duplicateReportIds([a, b, lone])].sort(), [a.id, b.id].sort());
  });
});
