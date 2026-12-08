import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  appendCorrectionNote,
  applyMovementDeltaToBalances,
  applyMovementsToBalances,
  buildInventoryCsv,
  classifyStockStatus,
  computeCountAdjustmentDelta,
  computeInventorySummaries,
  computeInventorySummariesFromBalances,
  formatInventoryQty,
  formatInventoryQtyWithPack,
  isAutoSyncedMovement,
  isEditableManualMovement,
  isMissingInventoryTableError,
  isPairedManualTransfer,
  isSackPackagedKgItem,
  normalizeInventorySiteKey,
  type ConsumableItemRow,
  type ConsumableMovementRow,
  type DbSiteBalanceRow,
} from '../inventory.ts';

const ITEMS: ConsumableItemRow[] = [
  {
    id: 'item-cl-gran',
    organization_id: 'org-1',
    code: 'CHLORINE_GRAN',
    name: 'Chlorine — Calcium Hypochlorite 70% (Granules)',
    category: 'chlorine',
    unit: 'kg',
    low_stock_threshold: 25,
    is_active: true,
    sort_order: 10,
  },
  {
    id: 'item-gas',
    organization_id: 'org-1',
    code: 'GASOLINE',
    name: 'Gasoline',
    category: 'fuel',
    unit: 'L',
    low_stock_threshold: 20,
    is_active: true,
    sort_order: 30,
  },
  {
    id: 'item-archived',
    organization_id: 'org-1',
    code: null,
    name: 'Old Filter Media',
    category: 'other',
    unit: 'bag',
    low_stock_threshold: 5,
    is_active: false,
    sort_order: 99,
  },
];

describe('consumables inventory helpers', () => {
  it('normalizes site keys, formats quantities, computes count deltas, and classifies stock status', () => {
    assert.equal(normalizeInventorySiteKey('  Well 4   BAR '), 'well 4 bar');
    assert.equal(formatInventoryQty(12.5, 'L'), '12.5 L');
    assert.equal(formatInventoryQty(40, 'kg'), '40 kg');
    assert.equal(formatInventoryQty(3.125, 'L'), '3.13 L');

    assert.equal(computeCountAdjustmentDelta(45.5, 42.25), -3.25);
    assert.equal(computeCountAdjustmentDelta(10, 15.125), 5.125);

    assert.equal(classifyStockStatus(0, 20), 'out');
    assert.equal(classifyStockStatus(-2, 20), 'discrepancy');
    assert.equal(classifyStockStatus(20, 20), 'low');
    assert.equal(classifyStockStatus(10, 20), 'low');
    assert.equal(classifyStockStatus(21, 20), 'ok');
    assert.equal(classifyStockStatus(5, 0), 'ok');
  });

  it('aggregates balances per well/pump site across auto and manual movements and exports safe CSV', () => {
    const movements: ConsumableMovementRow[] = [
      {
        id: 'm-1',
        organization_id: 'org-1',
        item_id: 'item-cl-gran',
        site_name: 'Well 4 BAR',
        movement_type: 'opening_stock',
        quantity_delta: 50,
        movement_date: '2026-11-20',
        activity_id: null,
        reference_no: null,
        notes: 'Initial count',
        created_by: 'u-1',
        created_at: '2026-11-20T01:00:00Z',
      },
      {
        id: 'm-2',
        organization_id: 'org-1',
        item_id: 'item-cl-gran',
        site_name: '  well 4   bar ',
        movement_type: 'activity_usage',
        quantity_delta: -30,
        movement_date: '2026-11-24',
        activity_id: 'act-1',
        reference_no: null,
        notes: 'Auto from Chlorine Refill log',
        created_by: 'u-2',
        created_at: '2026-11-24T04:00:00Z',
      },
      {
        id: 'm-3',
        organization_id: 'org-1',
        item_id: 'item-gas',
        site_name: 'Pavia Plant',
        movement_type: 'delivery',
        quantity_delta: 40,
        movement_date: '2026-11-21',
        activity_id: null,
        reference_no: 'DR-101',
        notes: null,
        created_by: 'u-1',
        created_at: '2026-11-21T02:00:00Z',
      },
      {
        id: 'm-4',
        organization_id: 'org-1',
        item_id: 'item-gas',
        site_name: 'Pavia Plant',
        movement_type: 'activity_usage',
        quantity_delta: -40,
        movement_date: '2026-11-25',
        activity_id: 'act-2',
        reference_no: null,
        notes: null,
        created_by: 'u-2',
        created_at: '2026-11-25T02:00:00Z',
      },
    ];

    const res = computeInventorySummaries({
      items: ITEMS,
      movements,
      savedSiteNames: ['Well 4 BAR', 'Empty Well 9'],
    });

    assert.equal(res.stats.totalSites, 3);
    assert.equal(res.stats.sitesWithStock, 2);
    assert.equal(res.stats.activeItems, 2);
    assert.equal(res.stats.lowCount, 1);
    assert.equal(res.stats.outCount, 1);
    // One restock meaning: sites with any low or out item (here the low site and the out site are different).
    assert.equal(res.stats.restockSiteCount, 2);

    const well4 = res.sites.find((s) => s.siteName === 'Well 4 BAR');
    assert.ok(well4);
    assert.equal(well4.balances.length, 1);
    assert.equal(well4.balances[0].balance, 20);
    assert.equal(well4.balances[0].status, 'low');
    assert.equal(well4.balances[0].lastMovementDate, '2026-11-24');

    const pavia = res.sites.find((s) => s.siteName === 'Pavia Plant');
    assert.ok(pavia);
    assert.equal(pavia.balances[0].balance, 0);
    assert.equal(pavia.balances[0].status, 'out');

    const csv = buildInventoryCsv(res.sites);
    assert.match(csv, /Well 4 BAR,.*20,kg,25,LOW,2026-11-24/);
    assert.match(csv, /Pavia Plant,Gasoline,Fuel,0,L,20,OUT,2026-11-25/);
  });

  it('detects missing inventory table errors across Postgres and PostgREST error shapes', () => {
    assert.equal(isMissingInventoryTableError({ code: '42P01' }), true);
    assert.equal(isMissingInventoryTableError({ code: 'PGRST205' }), true);
    assert.equal(isMissingInventoryTableError({ message: 'relation "consumable_items" does not exist' }), true);
    assert.equal(isMissingInventoryTableError({ message: 'permission denied' }), false);
    assert.equal(isMissingInventoryTableError(null), false);
  });

  it('aggregates balances directly from DB summary rows and incrementally applies newly saved movements', () => {
    const dbBalances: DbSiteBalanceRow[] = [
      {
        site_key: 'well 4 bar',
        site_name: 'Well 4 BAR',
        item_id: 'item-cl-gran',
        balance: 20,
        movement_count: 2,
        last_movement_date: '2026-11-24',
      },
      {
        site_key: 'pavia plant',
        site_name: 'Pavia Plant',
        item_id: 'item-gas',
        balance: 0,
        movement_count: 2,
        last_movement_date: '2026-11-25',
      },
    ];

    const summary = computeInventorySummariesFromBalances({
      items: ITEMS,
      balances: dbBalances,
      savedSiteNames: ['Well 4 BAR', 'Empty Well 9'],
    });
    assert.equal(summary.stats.totalSites, 3);
    assert.equal(summary.stats.sitesWithStock, 2);
    assert.equal(summary.stats.lowCount, 1);
    assert.equal(summary.stats.outCount, 1);

    const updatedBalances = applyMovementsToBalances(dbBalances, [
      {
        id: 'm-new-1',
        organization_id: 'org-1',
        item_id: 'item-gas',
        site_name: 'Pavia Plant',
        movement_type: 'delivery',
        quantity_delta: 35,
        movement_date: '2026-11-27',
        activity_id: null,
        reference_no: 'DR-500',
        notes: null,
        created_by: 'u-1',
        created_at: '2026-11-27T08:00:00Z',
      },
    ]);
    const postSummary = computeInventorySummariesFromBalances({
      items: ITEMS,
      balances: updatedBalances,
      savedSiteNames: ['Well 4 BAR', 'Empty Well 9'],
    });
    const pavia = postSummary.sites.find((s) => s.siteName === 'Pavia Plant');
    assert.equal(pavia?.balances[0].balance, 35);
    assert.equal(pavia?.balances[0].status, 'ok');
    assert.equal(pavia?.balances[0].movementCount, 3);
    assert.equal(pavia?.balances[0].lastMovementDate, '2026-11-27');
  });

  it('builds sanitized PostgREST OR filters for movement ledger search', async () => {
    const mod = await import('../inventory.ts');
    assert.equal(mod.sanitizePostgrestSearchToken('Well (4), DR-201*'), 'Well 4 DR-201');
    assert.equal(mod.buildInventoryLedgerOrFilter('   ', ['item-1']), null);
    assert.equal(
      mod.buildInventoryLedgerOrFilter('DR-201', ['item-gas']),
      'site_name.ilike.*DR-201*,reference_no.ilike.*DR-201*,notes.ilike.*DR-201*,item_id.in.(item-gas)',
    );
    assert.equal(
      mod.buildInventoryLedgerOrFilter('Pavia', []),
      'site_name.ilike.*Pavia*,reference_no.ilike.*Pavia*,notes.ilike.*Pavia*',
    );
  });

  it('identifies 25 kg sack-packaged PAC & Polymer items and formats kg alongside sack equivalents', () => {
    const pacItem: ConsumableItemRow = {
      id: 'item-pac',
      organization_id: 'org-1',
      code: 'PAC',
      name: 'Poly Aluminum Chloride (PAC)',
      category: 'chemical',
      unit: 'kg',
      low_stock_threshold: 50,
      is_active: true,
      sort_order: 25,
    };
    const polyItem: ConsumableItemRow = {
      id: 'item-poly',
      organization_id: 'org-1',
      code: 'POLYMER_CATIONIC',
      name: 'Polymer (Cationic)',
      category: 'chemical',
      unit: 'kg',
      low_stock_threshold: 25,
      is_active: true,
      sort_order: 26,
    };

    assert.equal(isSackPackagedKgItem(pacItem), true);
    assert.equal(isSackPackagedKgItem(polyItem), true);
    assert.equal(isSackPackagedKgItem(ITEMS[0]), false);
    assert.equal(isSackPackagedKgItem(ITEMS[1]), false);

    assert.equal(formatInventoryQtyWithPack(50, pacItem), '50 kg (2 sacks)');
    assert.equal(formatInventoryQtyWithPack(25, polyItem), '25 kg (1 sack)');
    assert.equal(formatInventoryQtyWithPack(-37.5, pacItem), '-37.5 kg (-1.5 sacks)');
    assert.equal(formatInventoryQtyWithPack(40, ITEMS[0]), '40 kg');
  });

  it('classifies auto vs manual vs paired-transfer movements and reconciles balance deltas cleanly', () => {
    const manualDelivery: ConsumableMovementRow = {
      id: 'm-edit',
      organization_id: 'org-1',
      item_id: 'item-cl-gran',
      site_name: 'Wakeboard Plant',
      movement_type: 'delivery',
      quantity_delta: 32,
      movement_date: '2026-12-05',
      activity_id: null,
      reference_no: null,
      notes: null,
      created_by: 'u-1',
      created_at: '2026-12-05T00:00:00Z',
    };
    const autoRow: ConsumableMovementRow = {
      ...manualDelivery,
      id: 'm-auto',
      activity_id: 'act-1',
      movement_type: 'activity_usage',
      quantity_delta: -10,
    };
    const xferOut: ConsumableMovementRow = {
      ...manualDelivery,
      id: 'm-x-out',
      site_name: 'Pavia Plant',
      movement_type: 'transfer_out',
      transfer_group_id: 'grp-1',
      quantity_delta: -90,
    };
    const xferIn: ConsumableMovementRow = {
      ...manualDelivery,
      id: 'm-x-in',
      site_name: 'Wakeboard Plant',
      movement_type: 'transfer_in',
      transfer_group_id: 'grp-1',
      quantity_delta: 90,
    };

    assert.equal(isAutoSyncedMovement(autoRow), true);
    assert.equal(isEditableManualMovement(autoRow), false);
    assert.equal(isEditableManualMovement(manualDelivery), true);
    assert.equal(isPairedManualTransfer(xferOut), true);
    assert.equal(isEditableManualMovement(xferOut), false);

    assert.equal(appendCorrectionNote(null, ''), null);
    assert.equal(appendCorrectionNote(null, 'Wrong DR weight'), '[Correction: Wrong DR weight]');
    assert.equal(appendCorrectionNote('Supplier DR-10', 'Typo'), 'Supplier DR-10 [Correction: Typo]');

    const initialBalances: DbSiteBalanceRow[] = [
      {
        site_key: 'wakeboard plant',
        site_name: 'Wakeboard Plant',
        item_id: 'item-cl-gran',
        balance: 122,
        movement_count: 2,
        last_movement_date: '2026-12-05',
      },
      {
        site_key: 'pavia plant',
        site_name: 'Pavia Plant',
        item_id: 'item-cl-gran',
        balance: 100,
        movement_count: 2,
        last_movement_date: '2026-12-05',
      },
    ];

    // Edit 32 kg -> 45 kg at Wakeboard Plant (+13 net)
    const afterEdit = applyMovementDeltaToBalances(
      initialBalances,
      [manualDelivery],
      [{ ...manualDelivery, quantity_delta: 45 }],
    );
    assert.equal(afterEdit.find((b) => b.site_key === 'wakeboard plant')?.balance, 135);
    assert.equal(afterEdit.find((b) => b.site_key === 'wakeboard plant')?.movement_count, 2);

    // Delete paired transfer legs together
    const afterDeleteTransfer = applyMovementDeltaToBalances(afterEdit, [xferOut, xferIn], []);
    assert.equal(afterDeleteTransfer.find((b) => b.site_key === 'wakeboard plant')?.balance, 45);
    assert.equal(afterDeleteTransfer.find((b) => b.site_key === 'pavia plant')?.balance, 190);
  });
});
