import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const css = fs.readFileSync(path.join(process.cwd(), 'app/styles/shell-and-ui.css'), 'utf8');

describe('printable sheet CSS', () => {
  it('re-shows the sheet with a selector that out-ranks the blanket visibility:hidden rule', () => {
    // `body:has(.x) *` is (0,1,1); a bare `.x *` (0,1,0) loses and every report prints blank.
    assert.match(css, /body:has\(\.bpwi-printable-sheet\) \.bpwi-printable-sheet \*/);
    assert.match(css, /body\[data-print-mode='sheet'\] \.bpwi-printable-sheet \*/);
    assert.doesNotMatch(css, /^\s*\.bpwi-printable-sheet \*,?\s*\{[^}]*visibility: visible/m);
  });

  it('removes hidden page content from layout so no blank trailing pages print', () => {
    assert.match(css, /\.app-main \*:not\(:has\(\.bpwi-printable-sheet\)\)/);
  });
});
