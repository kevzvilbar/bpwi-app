/**
 * Pure helper that inspects a Playwright JSON report and decides whether the authenticated mutation
 * workflows actually ran. A staging CI job where every workflow test was skipped (missing secrets,
 * guard mismatch) must fail instead of looking green.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

export const AUTHENTICATED_WORKFLOWS = ['@field-offline', '@field-pm', '@roster', '@pavia'] as const;

interface PwTest {
  status?: string;
}
interface PwSpec {
  title?: string;
  file?: string;
  tests?: PwTest[];
}
interface PwSuite {
  file?: string;
  specs?: PwSpec[];
  suites?: PwSuite[];
}
export interface PwReport {
  suites?: PwSuite[];
}

export interface WorkflowRunSummary {
  ok: boolean;
  ran: number;
  skipped: number;
  failed: number;
  problems: string[];
}

function* walk(suite: PwSuite, file?: string): Generator<{ spec: PwSpec; file?: string }> {
  const f = suite.file ?? file;
  for (const spec of suite.specs ?? []) yield { spec, file: spec.file ?? f };
  for (const child of suite.suites ?? []) yield* walk(child, f);
}

/** `minRan` is the number of workflow tests that must have executed (not skipped). */
export function summarizeWorkflowRun(
  report: PwReport,
  minRan: number,
  requiredTags: readonly string[] = [],
): WorkflowRunSummary {
  const missing = new Set(requiredTags);
  let ran = 0;
  let skipped = 0;
  let failed = 0;
  const problems: string[] = [];
  for (const top of report.suites ?? []) {
    for (const { spec, file } of walk(top)) {
      if (!file || !/(?:^|[\\/])workflows\.spec\.ts$/.test(file)) continue;
      for (const t of spec.tests ?? []) {
        if (t.status === 'skipped') {
          skipped += 1;
          problems.push(`skipped: ${spec.title ?? '(untitled)'}`);
        } else if (t.status !== 'expected' && t.status !== 'flaky') {
          failed += 1;
          problems.push(`failed: ${spec.title ?? '(untitled)'}`);
        } else {
          ran += 1;
          missing.delete(spec.title?.split(/\s+/)[0] ?? '');
        }
      }
    }
  }
  for (const tag of missing) problems.push(`missing successful workflow: ${tag}`);
  if (ran < minRan) problems.push(`expected at least ${minRan} workflow test(s) to run, but ${ran} ran`);
  return { ok: problems.length === 0, ran, skipped, failed, problems };
}
