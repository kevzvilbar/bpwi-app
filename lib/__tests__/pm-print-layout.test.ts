import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

describe('PM Calendar full-page print layout', () => {
  const css = fs.readFileSync(path.join(ROOT, 'app/styles/pm-sites-and-command.css'), 'utf8');
  const planner = fs.readFileSync(path.join(ROOT, 'components/PmPlanner.tsx'), 'utf8');

  it('collapses the 310px inspector column and stretches the calendar across the full landscape page on print', () => {
    const printBlock = css.slice(css.indexOf('@media print'));
    assert.ok(printBlock.includes('.pm-planner-page'), 'missing .pm-planner-page print rule');
    assert.ok(printBlock.includes('min-height: 184mm'), 'PM print container should fill landscape height');
    assert.ok(printBlock.includes('.pm-layout'), 'missing .pm-layout print override');
    assert.ok(printBlock.includes('width: 100%'), 'PM calendar must span 100% printable width');
    assert.ok(printBlock.includes(".pm-calendar-grid[data-rows='5']"), 'missing 5-row height distribution');
    assert.ok(printBlock.includes(".pm-calendar-grid[data-rows='6']"), 'missing 6-row height distribution');
    assert.ok(printBlock.includes('outline: none !important'), 'selected day outline should not print');
  });

  it('renders a print-only title header and data-rows attribute in PmPlanner', () => {
    assert.ok(planner.includes('className="card-pad w-full pm-planner-page"'));
    assert.ok(planner.includes('className="pm-print-header"'));
    assert.ok(planner.includes('className="pm-calendar-grid"'));
    assert.ok(planner.includes('data-rows={'));
  });
});
