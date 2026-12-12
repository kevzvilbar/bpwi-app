import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  consumableItemFormSchema,
  createGensetTimestampSchema,
  editStockMovementFormSchema,
  gensetCreateFormSchema,
  gensetSwapFormSchema,
  incidentReportSubmitSchema,
  operatorDraftFormSchema,
  orgBrandingFormSchema,
  signupDomainsFormSchema,
  stockMovementFormSchema,
  validateWithZod,
} from '../form-schemas.ts';

describe('lib/form-schemas (Zod client form validation)', () => {
  it('validates and normalizes consumable items', () => {
    const ok = validateWithZod(consumableItemFormSchema, {
      name: '  Engine Oil 15W-40 ',
      category: 'lubricant',
      unit: ' L ',
      threshold: '5.1234',
      unitCost: '425.12345',
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.data.name, 'Engine Oil 15W-40');
      assert.equal(ok.data.unit, 'L');
      assert.equal(ok.data.lowStockThreshold, 5.123);
      assert.equal(ok.data.unitCost, 425.1235);
    }

    const badName = validateWithZod(consumableItemFormSchema, {
      name: '   ',
      category: 'supplies',
      unit: 'pcs',
      threshold: '0',
      unitCost: '0',
    });
    assert.equal(badName.ok, false);
    if (!badName.ok) assert.equal(badName.error, 'Item name is required.');

    const negCost = validateWithZod(consumableItemFormSchema, {
      name: 'Salt',
      category: 'chemical',
      unit: 'kg',
      threshold: '1',
      unitCost: '-5',
    });
    assert.equal(negCost.ok, false);
    if (!negCost.ok) assert.equal(negCost.error, 'Unit cost must be 0 or greater.');
  });

  it('validates stock movement delivery, adjustment, and site transfers', () => {
    const noChangeAdj = validateWithZod(stockMovementFormSchema, {
      action: 'adjustment',
      hasSelectedItem: true,
      siteName: 'Well 4 BAR',
      quantityInput: '10',
      effectiveQty: 10,
      currentBalance: 10,
      movementDate: '2026-06-01',
    });
    assert.equal(noChangeAdj.ok, false);
    if (!noChangeAdj.ok) assert.equal(noChangeAdj.error, 'Physical count already matches the current balance.');

    const sameSiteTransfer = validateWithZod(stockMovementFormSchema, {
      action: 'transfer',
      hasSelectedItem: true,
      siteName: 'Well 4 BAR',
      destSiteName: 'well   4 bar',
      quantityInput: '5',
      effectiveQty: 5,
      currentBalance: 10,
      movementDate: '2026-06-01',
    });
    assert.equal(sameSiteTransfer.ok, false);
    if (!sameSiteTransfer.ok) assert.equal(sameSiteTransfer.error, 'Source and destination sites must be different.');

    const okTransfer = validateWithZod(stockMovementFormSchema, {
      action: 'transfer',
      hasSelectedItem: true,
      siteName: '  Well 4   BAR ',
      destSiteName: 'Well 7',
      quantityInput: '2',
      effectiveQty: 90,
      currentBalance: 100,
      movementDate: '2026-06-01',
      referenceNo: ' DR-1 ',
      notes: '  Emergency transfer ',
    });
    assert.equal(okTransfer.ok, true);
    if (okTransfer.ok) {
      assert.equal(okTransfer.data.cleanSite, 'Well 4 BAR');
      assert.equal(okTransfer.data.cleanDest, 'Well 7');
      assert.equal(okTransfer.data.qty, 90);
      assert.equal(okTransfer.data.cleanRef, 'DR-1');
    }
  });

  it('validates edit manual stock movements', () => {
    const zeroAdj = validateWithZod(editStockMovementFormSchema, {
      movementType: 'adjustment',
      hasSelectedItem: true,
      siteName: 'Well 4 BAR',
      quantityInput: '0',
      effectiveQty: 0,
      movementDate: '2026-06-01',
    });
    assert.equal(zeroAdj.ok, false);
    if (!zeroAdj.ok) assert.match(zeroAdj.error, /Adjustment delta cannot be 0/);

    const okUsage = validateWithZod(editStockMovementFormSchema, {
      movementType: 'manual_usage',
      hasSelectedItem: true,
      siteName: 'Well 4 BAR',
      quantityInput: '4.5',
      effectiveQty: 4.5,
      movementDate: '2026-06-01',
    });
    assert.equal(okUsage.ok, true);
    if (okUsage.ok) assert.equal(okUsage.data.nextDelta, -4.5);
  });

  it('validates genset creation, swaps, and effective timestamps', () => {
    const badCtrl = validateWithZod(gensetCreateFormSchema, {
      controlNo: '   ',
      status: 'active',
    });
    assert.equal(badCtrl.ok, false);
    if (!badCtrl.ok) assert.equal(badCtrl.error, 'Control # is required (e.g. GS-01).');

    const badSwap = validateWithZod(gensetSwapFormSchema, {
      gensetAId: 'g-1',
      gensetBId: 'g-1',
    });
    assert.equal(badSwap.ok, false);
    if (!badSwap.ok) assert.equal(badSwap.error, 'Pick two different gensets to swap.');

    const fixedNow = Date.parse('2026-06-01T12:00:00.000Z');
    const tsSchema = createGensetTimestampSchema(fixedNow);
    const futureRes = validateWithZod(tsSchema, '2026-06-01T12:15:00.000Z');
    assert.equal(futureRes.ok, false);
    if (!futureRes.ok) assert.equal(futureRes.error, 'Effective date/time cannot be in the future.');

    const blankRes = validateWithZod(tsSchema, '   ');
    assert.equal(blankRes.ok, true);
    if (blankRes.ok) assert.equal(blankRes.data, null);
  });

  it('validates operator drafts, signup domains, branding, and incident reports', () => {
    const badOp = validateWithZod(operatorDraftFormSchema, { full_name: '  ', sort_order: '10' });
    assert.equal(badOp.ok, false);
    if (!badOp.ok) assert.equal(badOp.error, 'Full name is required.');

    const okDomains = validateWithZod(signupDomainsFormSchema, {
      raw: '@BPWI.COM, example.org; bpwi.com',
    });
    assert.equal(okDomains.ok, true);
    if (okDomains.ok) assert.deepEqual(okDomains.data, ['bpwi.com', 'example.org']);

    const badDomain = validateWithZod(signupDomainsFormSchema, { raw: 'notadomain' });
    assert.equal(badDomain.ok, false);
    if (!badDomain.ok) {
      assert.equal(badDomain.error, 'Invalid email domain "notadomain". Use domains like example.com.');
    }

    const okBrand = validateWithZod(orgBrandingFormSchema, { appTitle: '  ', orgName: '  ' });
    assert.equal(okBrand.ok, true);
    if (okBrand.ok) {
      assert.equal(okBrand.data.appTitle, 'BPWI Plant Operations');
      assert.equal(okBrand.data.orgName, 'BP Waterworks, Inc.');
    }

    const badIncident = validateWithZod(incidentReportSubmitSchema, {
      involved_employees: '',
      incident_date: 'bad',
      incident_details: '',
      incident_causes: '',
      immediate_action_plan: '',
    });
    assert.equal(badIncident.ok, false);
    if (!badIncident.ok) {
      assert.equal(badIncident.fieldErrors.involved_employees, 'Enter the name(s) of involved employee(s).');
      assert.equal(badIncident.fieldErrors.incident_date, 'Select the date of the incident.');
      assert.equal(badIncident.fieldErrors.incident_details, 'Describe how the incident happened and what took place.');
      assert.equal(badIncident.fieldErrors.incident_causes, 'Provide the possible source or origin of the incident.');
      assert.equal(badIncident.fieldErrors.immediate_action_plan, 'State the immediate solutions or actions taken.');
    }
  });
});
