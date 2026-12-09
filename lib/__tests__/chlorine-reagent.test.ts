import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_REAGENT_SACHETS_PER_LOG,
  extractChlorineReagentSachets,
  hasReagentUsed,
  parseReagentSachets,
  validateChlorineResidualWithReagent,
  validateTankCleaningChlorineReagents,
} from '../chlorine-reagent.ts';

describe('chlorine-reagent strict gating helpers', () => {
  it('parses valid whole-number sachet counts and rejects decimals, negatives, and out-of-range values', () => {
    assert.equal(parseReagentSachets(''), null);
    assert.equal(parseReagentSachets('   '), null);
    assert.equal(parseReagentSachets(null), null);
    assert.equal(parseReagentSachets(undefined), null);
    assert.equal(parseReagentSachets('0'), 0);
    assert.equal(parseReagentSachets('1'), 1);
    assert.equal(parseReagentSachets(4), 4);
    assert.equal(parseReagentSachets(String(MAX_REAGENT_SACHETS_PER_LOG)), MAX_REAGENT_SACHETS_PER_LOG);

    assert.ok(Number.isNaN(parseReagentSachets('-1')));
    assert.ok(Number.isNaN(parseReagentSachets('1.5')));
    assert.ok(Number.isNaN(parseReagentSachets(1.5)));
    assert.ok(Number.isNaN(parseReagentSachets('abc')));
    assert.ok(Number.isNaN(parseReagentSachets(MAX_REAGENT_SACHETS_PER_LOG + 1)));
  });

  it('hasReagentUsed returns true strictly for integer >= 1', () => {
    assert.equal(hasReagentUsed(''), false);
    assert.equal(hasReagentUsed('0'), false);
    assert.equal(hasReagentUsed(0), false);
    assert.equal(hasReagentUsed('-1'), false);
    assert.equal(hasReagentUsed('1.5'), false);
    assert.equal(hasReagentUsed('1'), true);
    assert.equal(hasReagentUsed(3), true);
  });

  it('strictly blocks chlorine ppm / mg/L entry when no DPD reagents were used', () => {
    assert.equal(
      validateChlorineResidualWithReagent({ chlorineResidual: '', reagentSachets: '' }),
      null,
    );
    assert.equal(
      validateChlorineResidualWithReagent({ chlorineResidual: '', reagentSachets: '0' }),
      null,
    );
    assert.equal(
      validateChlorineResidualWithReagent({ chlorineResidual: '', reagentSachets: '1' }),
      null,
    );
    assert.equal(
      validateChlorineResidualWithReagent({ chlorineResidual: '0.65', reagentSachets: '1' }),
      null,
    );
    assert.equal(
      validateChlorineResidualWithReagent({ chlorineResidual: '0', reagentSachets: '1' }),
      null,
    );

    // Blocked when reagent sachets missing or 0
    assert.match(
      validateChlorineResidualWithReagent({ chlorineResidual: '0.65', reagentSachets: '' }) ?? '',
      /at least 1 pc/i,
    );
    assert.match(
      validateChlorineResidualWithReagent({ chlorineResidual: '0.65', reagentSachets: '0' }) ?? '',
      /at least 1 pc/i,
    );
    assert.match(
      validateChlorineResidualWithReagent({ chlorineResidual: '0', reagentSachets: '' }) ?? '',
      /at least 1 pc/i,
    );

    // Invalid sachet count or negative ppm rejected
    assert.match(
      validateChlorineResidualWithReagent({ chlorineResidual: '0.5', reagentSachets: '1.5' }) ?? '',
      /whole number/i,
    );
    assert.match(
      validateChlorineResidualWithReagent({ chlorineResidual: '-0.2', reagentSachets: '1' }) ?? '',
      /0 or more/i,
    );
  });

  it('strictly gates tank_cleaning Pre/Post Free Cl2 on DPD reagents', () => {
    assert.equal(
      validateTankCleaningChlorineReagents({ chlorinePre: '', chlorinePost: '', reagentSachets: '' }),
      null,
    );
    assert.equal(
      validateTankCleaningChlorineReagents({ chlorinePre: '0.4', chlorinePost: '0.85', reagentSachets: '2' }),
      null,
    );
    assert.match(
      validateTankCleaningChlorineReagents({ chlorinePre: '', chlorinePost: '0.85', reagentSachets: '' }) ?? '',
      /at least 1 pc/i,
    );
    assert.match(
      validateTankCleaningChlorineReagents({ chlorinePre: '0.3', chlorinePost: '', reagentSachets: '0' }) ?? '',
      /at least 1 pc/i,
    );
    assert.match(
      validateTankCleaningChlorineReagents({ chlorinePre: '-0.1', chlorinePost: '', reagentSachets: '1' }) ?? '',
      /0 or more/i,
    );
  });

  it('extracts DPD reagent sachet counts from top-level or nested tankCleaning details', () => {
    assert.equal(extractChlorineReagentSachets(null), 0);
    assert.equal(extractChlorineReagentSachets({}), 0);
    assert.equal(extractChlorineReagentSachets({ chlorineReagentSachets: 0 }), 0);
    assert.equal(extractChlorineReagentSachets({ chlorineReagentSachets: 2 }), 2);
    assert.equal(extractChlorineReagentSachets({ chlorineReagentSachets: '3' }), 3);
    assert.equal(extractChlorineReagentSachets({ tankCleaning: { chlorineReagentSachets: '2' } }), 2);
    assert.equal(extractChlorineReagentSachets({ chlorineReagentSachets: -1 }), 0);
  });
});
