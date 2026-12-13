import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('route fade', () => {
  it('animates opacity only, because a transform would trap position:fixed descendants', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'app/styles/layout-and-print.css'), 'utf8');
    const block = /@keyframes routeFadeIn\s*\{([\s\S]*?\n\})/.exec(css);
    assert.ok(block, 'routeFadeIn keyframes not found');
    assert.ok(!/transform/.test(block[1]), 'routeFadeIn must not animate transform');
  });
});
