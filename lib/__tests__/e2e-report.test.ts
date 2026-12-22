import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AUTHENTICATED_WORKFLOWS, summarizeWorkflowRun } from '../e2e-report.ts';

const spec = (title: string, status: string, file = 'workflows.spec.ts') => ({ title, file, tests: [{ status }] });
const report = (specs: unknown[]) => ({ suites: [{ file: 'workflows.spec.ts', suites: [{ specs }] }] });

describe('summarizeWorkflowRun', () => {
  it('passes when enough workflow tests ran and none were skipped or failed', () => {
    const r = summarizeWorkflowRun(report([spec('a', 'expected'), spec('b', 'expected'), spec('c', 'flaky')]) as never, 3);
    assert.equal(r.ok, true);
    assert.equal(r.ran, 3);
  });

  it('fails when workflow tests were skipped (e.g. missing secrets)', () => {
    const r = summarizeWorkflowRun(report([spec('a', 'expected'), spec('b', 'skipped'), spec('c', 'skipped')]) as never, 3);
    assert.equal(r.ok, false);
    assert.equal(r.skipped, 2);
    assert.ok(r.problems.some((p) => p.startsWith('skipped: b')));
  });

  it('fails on failed tests', () => {
    const r = summarizeWorkflowRun(report([spec('a', 'expected'), spec('b', 'unexpected'), spec('c', 'expected')]) as never, 3);
    assert.equal(r.ok, false);
    assert.equal(r.failed, 1);
  });

  it('fails when fewer tests ran than required, even with none skipped', () => {
    const r = summarizeWorkflowRun(report([spec('a', 'expected')]) as never, 3);
    assert.equal(r.ok, false);
    assert.match(r.problems.join('\n'), /expected at least 3/);
  });

  it('ignores tests from other spec files, such as the smoke tests', () => {
    const r = summarizeWorkflowRun(
      { suites: [{ file: 'smoke.spec.ts', specs: [spec('smoke', 'skipped', 'smoke.spec.ts')] }, ...report([spec('a', 'expected')]).suites] } as never,
      1,
    );
    assert.equal(r.ok, true);
    assert.equal(r.skipped, 0);
  });

  it('does not count an unrecognized or missing outcome as a completed test', () => {
    const r = summarizeWorkflowRun(report([spec('offline', 'expected'), spec('pm', '')]) as never, 2);
    assert.equal(r.ok, false);
    assert.equal(r.ran, 1);
    assert.equal(r.failed, 1);
  });

  it('requires each named workflow even if other tests reach the count', () => {
    const specs = AUTHENTICATED_WORKFLOWS.map(tag => spec(tag + ' example', 'expected'));
    assert.equal(summarizeWorkflowRun(report(specs) as never, 4, AUTHENTICATED_WORKFLOWS).ok, true);
    const partial = report([...specs.slice(0, 3), specs[0], spec('@pavia-extra', 'expected')]);
    const result = summarizeWorkflowRun(partial as never, 4, AUTHENTICATED_WORKFLOWS);
    assert.equal(result.ok, false);
    assert.deepEqual(result.problems, ['missing successful workflow: @pavia']);
  });

  it('fails on an empty report', () => {
    assert.equal(summarizeWorkflowRun({} as never, 3).ok, false);
  });
});
