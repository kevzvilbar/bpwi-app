// Fails when the authenticated mutation workflows in e2e/workflows.spec.ts were skipped or failed.
// Usage: node scripts/assert-e2e-workflows-ran.mjs <playwright-json-report> [minRan=5]
import fs from 'node:fs';
import { AUTHENTICATED_WORKFLOWS, summarizeWorkflowRun } from '../lib/e2e-report.ts';

const [reportPath, minRanArg] = process.argv.slice(2);
if (!reportPath) {
  console.error('usage: assert-e2e-workflows-ran.mjs <report.json> [minRan]');
  process.exit(2);
}
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
const summary = summarizeWorkflowRun(report, Number(minRanArg ?? 5), AUTHENTICATED_WORKFLOWS);
console.log(`workflow tests: ${summary.ran} ran, ${summary.skipped} skipped, ${summary.failed} failed`);
for (const p of summary.problems) console.error(`  - ${p}`);
process.exit(summary.ok ? 0 : 1);
