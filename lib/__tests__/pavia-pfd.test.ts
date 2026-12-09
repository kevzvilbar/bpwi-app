import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PAVIA_PLANT_CHILD_SITE_NAMES,
  PAVIA_PFD_FILTRATION_TRAINS,
  PAVIA_PFD_PIPE_LEGEND,
  PAVIA_PFD_STAGES,
} from '../pavia-pfd.ts';

describe('Pavia Plant Process Flow Diagram (Sheet No. 1) definitions', () => {
  it('defines all 8 process stages in sequential order from raw intake to distribution', () => {
    assert.equal(PAVIA_PFD_STAGES.length, 8);
    assert.deepEqual(
      PAVIA_PFD_STAGES.map((s) => s.id),
      [
        'intake_dosing',
        'flocculation',
        'clarification',
        'settling',
        'pre_mmf_feed',
        'filtration',
        'product_storage',
        'distribution',
      ],
    );
    PAVIA_PFD_STAGES.forEach((stage, i) => {
      assert.equal(stage.step, i + 1);
    });
  });

  it('lists all 11 physical process tank/basin child sites and matches the exact Sheet No. 1 MMF -> BF mapping', () => {
    assert.equal(PAVIA_PLANT_CHILD_SITE_NAMES.length, 11);
    assert.deepEqual(PAVIA_PLANT_CHILD_SITE_NAMES, [
      'Pavia Plant Floc Tank 1',
      'Pavia Plant Floc Tank 2',
      'Pavia Plant Floc Tank 3',
      'Pavia Plant Clarifier 1',
      'Pavia Plant Clarifier 2',
      'Pavia Plant Settling Tank 1',
      'Pavia Plant Settling Tank 2',
      'Pavia Plant Product Tank 1',
      'Pavia Plant Product Tank 2',
      'Pavia Plant Product Tank 3',
      'Pavia Plant Product Tank 4',
    ]);

    assert.deepEqual(
      PAVIA_PFD_FILTRATION_TRAINS.map((t) => ({ mmf: t.mmfUnit, housings: t.housings })),
      [
        { mmf: 'MMF 1', housings: ['BF1', 'BF2', 'BF3'] },
        { mmf: 'MMF 2', housings: ['BF4', 'BF5', 'BF6'] },
        { mmf: 'MMF 3', housings: ['BF7', 'BF8', 'BF9'] },
        { mmf: 'MMF 4', housings: ['BF10', 'BF11', 'BF12'] },
      ],
    );

    assert.deepEqual(
      PAVIA_PFD_PIPE_LEGEND.map((p) => p.size),
      ['2 in', '4 in', '8 in', '10 in'],
    );
  });
});
