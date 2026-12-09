import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChemicalDosingPayload,
  convertChemicalKgToSacks,
  convertChemicalToKg,
  describeChemicalDosing,
  formatKgWithSacks,
  hydrateChemicalDosingDetails,
  INITIAL_CHEMICAL_DOSING_STATE,
  isPaviaPlantSite,
  resolvePaviaPlantSiteName,
  validateChemicalDosing,
} from '../chemical-dosing.ts';
import {
  INITIAL_ACTIVITY_DETAIL_FIELDS,
  mergeActivityDetailDefaults,
} from '../activity-logger-details.ts';

describe('chemical-dosing helpers (PAC & Polymer)', () => {
  it('enforces Pavia Plant location matching and resolves saved catalog casing', () => {
    assert.equal(isPaviaPlantSite('Pavia Plant'), true);
    assert.equal(isPaviaPlantSite('  pavia   plant '), true);
    assert.equal(isPaviaPlantSite('Wakeboard Plant'), false);
    assert.equal(isPaviaPlantSite(''), false);
    assert.equal(resolvePaviaPlantSiteName(['BAR Phase 2', 'Pavia Plant']), 'Pavia Plant');
    assert.equal(resolvePaviaPlantSiteName(['BAR Phase 2']), 'Pavia Plant');
  });

  it('converts between sacks/bags (25 kg) and kg cleanly', () => {
    assert.equal(convertChemicalToKg(2, 'sacks'), 50);
    assert.equal(convertChemicalToKg(1.5, 'sacks'), 37.5);
    assert.equal(convertChemicalToKg(12.5, 'kg'), 12.5);
    assert.equal(convertChemicalKgToSacks(50), 2);
    assert.equal(convertChemicalKgToSacks(12.5), 0.5);
    assert.equal(formatKgWithSacks(50), '50 kg (2 sacks)');
    assert.equal(formatKgWithSacks(25), '25 kg (1 sack)');
    assert.equal(formatKgWithSacks(12.5), '12.5 kg (0.5 sacks)');
  });

  it('builds structured payloads and hydrates legacy/kg-only rows', () => {
    const payload = buildChemicalDosingPayload({
      pacAmount: '2',
      pacUnit: 'sacks',
      polymerAmount: '10',
      polymerUnit: 'kg',
    });
    assert.deepEqual(payload, {
      pacAmount: 2,
      pacUnit: 'sacks',
      pacKg: 50,
      pacSacks: 2,
      polymerAmount: 10,
      polymerUnit: 'kg',
      polymerKg: 10,
      polymerSacks: 0.4,
    });

    const hydrated = hydrateChemicalDosingDetails(payload);
    assert.deepEqual(hydrated, {
      pacAmount: '2',
      pacUnit: 'sacks',
      polymerAmount: '10',
      polymerUnit: 'kg',
    });

    const kgFallback = hydrateChemicalDosingDetails({ pacKg: 25 });
    assert.equal(kgFallback.pacAmount, '25');
    assert.equal(kgFallback.pacUnit, 'kg');
  });

  it('validates Pavia Plant restriction and requires at least one positive quantity', () => {
    assert.match(
      validateChemicalDosing({ ...INITIAL_CHEMICAL_DOSING_STATE, pacAmount: '2' }, 'BAR Phase 2') ?? '',
      /only at Pavia Plant/,
    );
    assert.match(
      validateChemicalDosing(INITIAL_CHEMICAL_DOSING_STATE, 'Pavia Plant') ?? '',
      /positive quantity/,
    );
    assert.match(
      validateChemicalDosing({ ...INITIAL_CHEMICAL_DOSING_STATE, pacAmount: '-1' }, 'Pavia Plant') ?? '',
      /0 or more/,
    );
    assert.equal(
      validateChemicalDosing({ ...INITIAL_CHEMICAL_DOSING_STATE, pacAmount: '2', pacUnit: 'sacks' }, 'Pavia Plant'),
      null,
    );
    assert.equal(
      validateChemicalDosing({ ...INITIAL_CHEMICAL_DOSING_STATE, polymerAmount: '12.5', polymerUnit: 'kg' }, 'Pavia Plant'),
      null,
    );
  });

  it('describes PAC and Polymer telemetry and remarks cleanly with sack equivalents', () => {
    assert.deepEqual(
      describeChemicalDosing({
        pacAmount: 2,
        pacUnit: 'sacks',
        pacKg: 50,
        polymerAmount: 25,
        polymerUnit: 'kg',
        polymerKg: 25,
      }),
      [
        { label: 'Poly Aluminum Chloride (PAC)', value: '50 kg (2 sacks)' },
        { label: 'Polymer (Cationic)', value: '25 kg (1 sack)' },
      ],
    );
    assert.deepEqual(describeChemicalDosing({ polymerAmount: 1, polymerUnit: 'bags' }), [
      { label: 'Polymer (Cationic)', value: '25 kg (1 sack)' },
    ]);
  });

  it('upgrades legacy drafts missing chemicalDosing and guards undefined state inputs', () => {
    const legacyDraftDetails = {
      pressurePsi: '42',
    } as Record<string, unknown>;
    const merged = mergeActivityDetailDefaults(
      legacyDraftDetails as unknown as Partial<typeof INITIAL_ACTIVITY_DETAIL_FIELDS>,
    );
    assert.equal(merged.pressurePsi, '42');
    assert.deepEqual(merged.chemicalDosing, INITIAL_CHEMICAL_DOSING_STATE);
    assert.deepEqual(merged.chlorine, INITIAL_ACTIVITY_DETAIL_FIELDS.chlorine);
    assert.deepEqual(merged.fuel, INITIAL_ACTIVITY_DETAIL_FIELDS.fuel);

    const nullMerged = mergeActivityDetailDefaults(undefined);
    assert.deepEqual(nullMerged.chemicalDosing, INITIAL_CHEMICAL_DOSING_STATE);

    assert.match(validateChemicalDosing(undefined, 'Pavia Plant') ?? '', /positive quantity/);
    assert.deepEqual(buildChemicalDosingPayload(undefined), {
      pacAmount: null,
      pacUnit: null,
      pacKg: null,
      pacSacks: null,
      polymerAmount: null,
      polymerUnit: null,
      polymerKg: null,
      polymerSacks: null,
    });
  });
});

describe('chemical-dosing helpers: polymer in grams', () => {
  it('converts grams to kg at 1000 g per kg without affecting kg or sacks', () => {
    assert.equal(convertChemicalToKg(500, 'g'), 0.5);
    assert.equal(convertChemicalToKg(1, 'g'), 0.001);
    assert.equal(convertChemicalToKg(2500, 'g'), 2.5);
    assert.equal(convertChemicalToKg(10, 'kg'), 10);
    assert.equal(convertChemicalToKg(2, 'sacks'), 50);
  });

  it('stores grams in the payload together with the kg value used for inventory', () => {
    const payload = buildChemicalDosingPayload({
      ...INITIAL_CHEMICAL_DOSING_STATE,
      polymerAmount: '500',
      polymerUnit: 'g',
    });
    assert.equal(payload.polymerAmount, 500);
    assert.equal(payload.polymerUnit, 'g');
    assert.equal(payload.polymerKg, 0.5);
    assert.equal(payload.polymerSacks, 0.02);
  });

  it('hydrates and describes a saved gram log, and accepts common spellings', () => {
    assert.equal(hydrateChemicalDosingDetails({ polymerAmount: 500, polymerUnit: 'g' }).polymerUnit, 'g');
    assert.equal(hydrateChemicalDosingDetails({ polymerAmount: 500, polymerUnit: 'Grams' }).polymerUnit, 'g');
    assert.deepEqual(describeChemicalDosing({ polymerAmount: 500, polymerUnit: 'g' }), [
      { label: 'Polymer (Cationic)', value: '0.5 kg (0.02 sacks)' },
    ]);
  });

  it('rejects a polymer dose below 1 g because stock is tracked to 0.001 kg', () => {
    const base = { ...INITIAL_CHEMICAL_DOSING_STATE, polymerUnit: 'g' as const };
    assert.match(validateChemicalDosing({ ...base, polymerAmount: '0.4' }, 'Pavia Plant') ?? '', /at least 1 g/);
    assert.equal(validateChemicalDosing({ ...base, polymerAmount: '1' }, 'Pavia Plant'), null);
    assert.equal(validateChemicalDosing({ ...base, polymerAmount: '500' }, 'Pavia Plant'), null);
  });
});

