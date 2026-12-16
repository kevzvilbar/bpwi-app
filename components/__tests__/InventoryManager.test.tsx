import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import InventoryManager from '@/components/InventoryManager';
import type { ConsumableItemRow, ConsumableMovementRow } from '@/lib/inventory';

type QueryResult<T = unknown> = Promise<{ data: T; error: { message: string } | null }>;

const movementInsertPayloads: Array<Array<Record<string, unknown>>> = [];
const movementUpdateCalls: Array<{ id: string; activityNull: boolean; payload: Record<string, unknown> }> = [];
const movementDeleteCalls: Array<{ col: string; val: string; activityNull: boolean }> = [];
const itemInsertPayloads: Array<Record<string, unknown>> = [];

const rangeMock = vi.fn<() => QueryResult<Record<string, unknown>[]> & { count?: number }>();
const movementQueryFilters: Array<{ op: string; args: unknown[] }> = [];
const movementQueryChain = {
  eq: (...args: unknown[]) => {
    movementQueryFilters.push({ op: 'eq', args });
    return movementQueryChain;
  },
  in: (...args: unknown[]) => {
    movementQueryFilters.push({ op: 'in', args });
    return movementQueryChain;
  },
  not: (...args: unknown[]) => {
    movementQueryFilters.push({ op: 'not', args });
    return movementQueryChain;
  },
  is: (...args: unknown[]) => {
    movementQueryFilters.push({ op: 'is', args });
    return movementQueryChain;
  },
  or: (...args: unknown[]) => {
    movementQueryFilters.push({ op: 'or', args });
    return movementQueryChain;
  },
  order: () => movementQueryChain,
  range: () => rangeMock(),
};
const movementSelectMock = vi.fn(() => movementQueryChain);
const movementInsertSelectMock = vi.fn<() => QueryResult<Record<string, unknown>[]>>();
const movementInsertMock = vi.fn((payload: Array<Record<string, unknown>>) => {
  movementInsertPayloads.push(payload);
  return { select: movementInsertSelectMock };
});
const movementUpdateSelectMock = vi.fn<() => QueryResult<Record<string, unknown>[]>>();
const movementUpdateMock = vi.fn((payload: Record<string, unknown>) => ({
  eq: (col: string, val: string) => ({
    is: (isCol: string, isVal: unknown) => {
      if (col === 'id') {
        movementUpdateCalls.push({
          id: val,
          activityNull: isCol === 'activity_id' && isVal === null,
          payload,
        });
      }
      return { select: movementUpdateSelectMock };
    },
  }),
}));
const movementDeleteSelectMock = vi.fn<() => QueryResult<Record<string, unknown>[]>>();
const movementDeleteMock = vi.fn(() => ({
  eq: (col: string, val: string) => ({
    is: (isCol: string, isVal: unknown) => {
      movementDeleteCalls.push({
        col,
        val,
        activityNull: isCol === 'activity_id' && isVal === null,
      });
      return { select: movementDeleteSelectMock };
    },
  }),
}));

const itemSingleMock = vi.fn<() => QueryResult<Record<string, unknown>>>();
const itemInsertMock = vi.fn((payload: Record<string, unknown>) => {
  itemInsertPayloads.push(payload);
  return { select: () => ({ single: itemSingleMock }) };
});

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table === 'consumable_movements') {
        return {
          select: movementSelectMock,
          insert: movementInsertMock,
          update: movementUpdateMock,
          delete: movementDeleteMock,
        };
      }
      if (table === 'consumable_items') {
        return {
          insert: itemInsertMock,
          update: () => ({ eq: () => ({ select: () => ({ single: itemSingleMock }) }) }),
        };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

const ITEMS: ConsumableItemRow[] = [
  {
    id: 'item-cl',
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
];

const MOVEMENTS: ConsumableMovementRow[] = [
  {
    id: 'mv-1',
    organization_id: 'org-1',
    item_id: 'item-cl',
    site_name: 'Well 4 BAR',
    movement_type: 'opening_stock',
    quantity_delta: 40,
    movement_date: '2026-11-20',
    activity_id: null,
    reference_no: null,
    notes: 'Initial stock',
    created_by: 'u-mgr',
    created_at: '2026-11-20T00:00:00Z',
  },
  {
    id: 'mv-2',
    organization_id: 'org-1',
    item_id: 'item-gas',
    site_name: 'Well 4 BAR',
    movement_type: 'delivery',
    quantity_delta: 15,
    movement_date: '2026-11-21',
    activity_id: null,
    reference_no: 'DR-201',
    notes: 'Gasoline delivery',
    created_by: 'u-mgr',
    created_at: '2026-11-21T00:00:00Z',
  },
];

describe('InventoryManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    movementInsertPayloads.length = 0;
    movementUpdateCalls.length = 0;
    movementDeleteCalls.length = 0;
    itemInsertPayloads.length = 0;
    movementQueryFilters.length = 0;
    movementUpdateSelectMock.mockResolvedValue({ data: [], error: null });
    movementDeleteSelectMock.mockResolvedValue({ data: [], error: null });

    movementInsertSelectMock.mockImplementation(async () => {
      const latest = movementInsertPayloads[movementInsertPayloads.length - 1] ?? [];
      return {
        data: latest.map((row, idx) => ({
          id: `mv-new-${movementInsertPayloads.length}-${idx}`,
          activity_id: null,
          created_at: '2026-11-26T08:00:00Z',
          ...row,
        })),
        error: null,
      };
    });

    rangeMock.mockResolvedValue({ data: [], error: null });

    itemSingleMock.mockImplementation(async () => {
      const latest = itemInsertPayloads[itemInsertPayloads.length - 1] ?? {};
      return {
        data: {
          id: `item-new-${itemInsertPayloads.length}`,
          code: null,
          is_active: true,
          sort_order: 200,
          created_at: '2026-11-26T08:00:00Z',
          updated_at: '2026-11-26T08:00:00Z',
          ...latest,
        },
        error: null,
      };
    });
  });

  it('shows read-only per-site stock balances for operators without management buttons', async () => {
    render(
      <InventoryManager
        orgId="org-1"
        userId="u-op"
        today="2026-11-26"
        canManage={false}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialMovements={MOVEMENTS}
        savedSiteNames={['Well 4 BAR']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar' }}
      />,
    );

    expect(screen.getByText('Well 4 BAR')).toBeInTheDocument();
    expect(screen.getByText('40 kg')).toBeInTheDocument();
    expect(screen.getByText('15 L')).toBeInTheDocument();
    expect(screen.getByText('Low')).toBeInTheDocument();
    // Compact summary strip: one "needs restock" meaning (sites), with item-level low/out counts as detail.
    const summary = screen.getByRole('group', { name: 'Inventory summary' });
    expect(summary).toHaveTextContent('Needs restock');
    expect(summary).toHaveTextContent('1 site');
    expect(summary).toHaveTextContent('1 low · 0 out');
    expect(screen.queryByText('Low Stock Alerts')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Record Stock' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '+ Add Consumable' })).not.toBeInTheDocument();

    // Unit costs in Catalog are hidden for operators
    await userEvent.setup().click(screen.getByRole('tab', { name: /Catalog \(2\)/i }));
    expect(screen.queryByText(/Unit Cost/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/₱/)).not.toBeInTheDocument();
  });

  it('lets managers record a count correction delta and add a new consumable item', async () => {
    const user = userEvent.setup();
    render(
      <InventoryManager
        orgId="org-1"
        userId="u-mgr"
        today="2026-11-26"
        canManage={true}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialMovements={MOVEMENTS}
        savedSiteNames={['Well 4 BAR']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar' }}
      />,
    );

    // Open row menu for Well 4 BAR Chlorine (currently 40 kg -> count 32.5 kg => -7.5 kg) and click Count
    const menuTriggers = screen.getAllByRole('button', { name: /Actions for /i });
    await user.click(menuTriggers[0]);
    await user.click(screen.getByRole('menuitem', { name: 'Count' }));

    const dialog = screen.getByRole('dialog', { name: 'Record stock movement' });
    expect(within(dialog).getByText('40 kg')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Physical Count'), '32.5');
    expect(within(dialog).getByText('-7.5 kg')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save Movement' }));

    await waitFor(() => {
      expect(movementInsertMock).toHaveBeenCalledTimes(1);
    });
    expect(movementInsertPayloads[0][0]).toEqual(
      expect.objectContaining({
        organization_id: 'org-1',
        item_id: 'item-cl',
        site_name: 'Well 4 BAR',
        movement_type: 'adjustment',
        quantity_delta: -7.5,
      }),
    );
    expect(screen.getByText('32.5 kg')).toBeInTheDocument();

    // Add a new custom consumable item ("Engine Oil 15W-40")
    await user.click(screen.getByRole('button', { name: '+ Add Consumable' }));
    const itemDialog = screen.getByRole('dialog', { name: 'Add consumable item' });
    await user.type(within(itemDialog).getByLabelText('Item Name'), 'Engine Oil 15W-40');
    await user.selectOptions(within(itemDialog).getByLabelText('Category'), 'lubricant');
    const unitInput = within(itemDialog).getByLabelText('Unit');
    await user.clear(unitInput);
    await user.type(unitInput, 'L');
    const costInput = within(itemDialog).getByLabelText('Unit Cost (PHP)');
    await user.clear(costInput);
    await user.type(costInput, '320.5');
    await user.click(within(itemDialog).getByRole('button', { name: 'Add Consumable' }));

    await waitFor(() => {
      expect(itemInsertMock).toHaveBeenCalledTimes(1);
    });
    expect(itemInsertPayloads[0]).toEqual(
      expect.objectContaining({
        organization_id: 'org-1',
        name: 'Engine Oil 15W-40',
        category: 'lubricant',
        unit: 'L',
        unit_cost: 320.5,
      }),
    );
    expect(screen.getByRole('tab', { name: /Catalog \(3\)/i })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Catalog \(3\)/i }));
    expect(screen.getAllByText('₱320.50').length).toBeGreaterThan(0);
  });

  it('uses DB-aggregated balances when supplied and paginates the movement ledger', async () => {
    const user = userEvent.setup();
    rangeMock.mockResolvedValueOnce({
      data: [
        {
          id: 'mv-3',
          organization_id: 'org-1',
          item_id: 'item-gas',
          site_name: 'Well 4 BAR',
          movement_type: 'manual_usage',
          quantity_delta: -5,
          movement_date: '2026-11-19',
          activity_id: null,
          reference_no: null,
          notes: 'Older generator run',
          created_by: 'u-mgr',
          created_at: '2026-11-19T00:00:00Z',
        },
      ],
      error: null,
      count: 3,
    } as never);

    render(
      <InventoryManager
        orgId="org-1"
        userId="u-op"
        today="2026-11-26"
        canManage={false}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialBalances={[
          {
            site_key: 'well 4 bar',
            site_name: 'Well 4 BAR',
            item_id: 'item-cl',
            balance: 77,
            movement_count: 5,
            last_movement_date: '2026-11-26',
          },
        ]}
        initialMovements={MOVEMENTS}
        initialTotalMovements={3}
        ledgerPageSize={2}
        savedSiteNames={['Well 4 BAR']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar' }}
      />,
    );

    expect(screen.getByText('77 kg')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Movement Ledger \(3\)/i }));
    expect(screen.getByText('Showing 2 of 3 movements')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more movements' }));
    await waitFor(() => {
      expect(screen.getAllByText('Older generator run').length).toBeGreaterThan(0);
    });
  });

  it('runs movement ledger search and filters in the database query when paginated', async () => {
    const user = userEvent.setup();
    const olderAutoRow: ConsumableMovementRow = {
      id: 'mv-old-99',
      organization_id: 'org-1',
      item_id: 'item-gas',
      site_name: 'Depot Pump',
      movement_type: 'activity_delivery',
      quantity_delta: 40,
      movement_date: '2026-10-01',
      activity_id: 'act-99',
      reference_no: 'DR-OLD-99',
      notes: 'Historical fuel receipt',
      created_by: 'u-mgr',
      created_at: '2026-10-01T00:00:00Z',
    };

    rangeMock
      .mockResolvedValueOnce({ data: [olderAutoRow], error: null, count: 1 } as never)
      .mockResolvedValueOnce({ data: [olderAutoRow], error: null, count: 1 } as never);

    render(
      <InventoryManager
        orgId="org-1"
        userId="u-op"
        today="2026-11-26"
        canManage={false}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialBalances={[
          {
            site_key: 'well 4 bar',
            site_name: 'Well 4 BAR',
            item_id: 'item-cl',
            balance: 40,
            movement_count: 2,
            last_movement_date: '2026-11-26',
          },
        ]}
        initialMovements={MOVEMENTS}
        initialTotalMovements={120}
        ledgerPageSize={2}
        savedSiteNames={['Well 4 BAR']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar' }}
      />,
    );

    await user.click(screen.getByRole('tab', { name: /Movement Ledger \(120\)/i }));
    await user.click(screen.getByRole('tab', { name: 'Auto from Logs' }));

    await waitFor(() => {
      expect(screen.getAllByText('Historical fuel receipt').length).toBeGreaterThan(0);
    });
    expect(movementQueryFilters).toContainEqual({
      op: 'not',
      args: ['activity_id', 'is', null],
    });

    await user.selectOptions(screen.getByLabelText('Filter ledger by item'), 'item-gas');
    await user.type(screen.getByLabelText('Search site or consumable'), 'DR-OLD-99');

    await waitFor(() => {
      expect(movementQueryFilters.some((f) => f.op === 'or')).toBe(true);
    });
    expect(movementQueryFilters).toContainEqual({
      op: 'eq',
      args: ['item_id', 'item-gas'],
    });
  });

  it('supports container/pack quick-entry when transferring chlorine between Pavia Plant and Wakeboard Plant in /inventory', async () => {
    const user = userEvent.setup();
    movementInsertSelectMock.mockResolvedValueOnce({
      data: [
        {
          id: 'mv-xfer-out',
          organization_id: 'org-1',
          item_id: 'item-cl',
          site_name: 'Pavia Plant',
          movement_type: 'transfer_out',
          quantity_delta: -90,
          movement_date: '2026-12-03',
          activity_id: null,
          reference_no: 'XFER-01',
          notes: 'Transferred to Wakeboard Plant [2 × 45 kg drums]',
          created_by: 'u-mgr',
          created_at: '2026-12-03T08:00:00Z',
        },
        {
          id: 'mv-xfer-in',
          organization_id: 'org-1',
          item_id: 'item-cl',
          site_name: 'Wakeboard Plant',
          movement_type: 'transfer_in',
          quantity_delta: 90,
          movement_date: '2026-12-03',
          activity_id: null,
          reference_no: 'XFER-01',
          notes: 'Transferred from Pavia Plant [2 × 45 kg drums]',
          created_by: 'u-mgr',
          created_at: '2026-12-03T08:00:00Z',
        },
      ],
      error: null,
    });

    render(
      <InventoryManager
        orgId="org-1"
        userId="u-mgr"
        today="2026-12-03"
        canManage={true}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialMovements={MOVEMENTS}
        savedSiteNames={['Pavia Plant', 'Wakeboard Plant']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar' }}
      />,
    );

    await user.click(screen.getByRole('button', { name: '+ Record Stock' }));
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText('Movement Action'), 'transfer');
    await user.selectOptions(within(dialog).getByLabelText('Consumable Item'), 'item-cl');

    const fromInput = within(dialog).getByLabelText('From Site / Well');
    await user.clear(fromInput);
    await user.type(fromInput, 'Pavia Plant');
    await user.type(within(dialog).getByLabelText('To Site / Well'), 'Wakeboard Plant');

    await user.selectOptions(within(dialog).getByLabelText('Pack / Unit'), 'drum_45kg');
    await user.type(within(dialog).getByLabelText('Quantity'), '2');
    expect(within(dialog).getByText(/= 90 kg/)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('DR / Receipt #'), 'XFER-01');
    await user.click(within(dialog).getByRole('button', { name: 'Save Movement' }));

    await waitFor(() => expect(movementInsertPayloads.length).toBe(1));
    expect(movementInsertPayloads[0]).toEqual([
      expect.objectContaining({
        item_id: 'item-cl',
        site_name: 'Pavia Plant',
        movement_type: 'transfer_out',
        quantity_delta: -90,
        reference_no: 'XFER-01',
      }),
      expect.objectContaining({
        item_id: 'item-cl',
        site_name: 'Wakeboard Plant',
        movement_type: 'transfer_in',
        quantity_delta: 90,
        reference_no: 'XFER-01',
      }),
    ]);
  });

  it('flags negative stock as Discrepancy instead of Out and emphasizes Reconcile Count', () => {
    render(
      <InventoryManager
        orgId="org-1"
        userId="u-mgr"
        today="2026-12-03"
        canManage={true}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialBalances={[
          {
            site_key: 'pavia plant',
            site_name: 'Pavia Plant',
            item_id: 'item-cl',
            balance: -15,
            movement_count: 1,
            last_movement_date: '2026-12-03',
          },
        ]}
        initialMovements={MOVEMENTS}
        savedSiteNames={['Pavia Plant']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar' }}
      />,
    );

    expect(screen.getByText('1 Discrepancy')).toBeInTheDocument();
    expect(screen.getByText('Discrepancy')).toBeInTheDocument();
    // Discrepancies are counted separately from restock: this site is not "needs restock".
    const summary = screen.getByRole('group', { name: 'Inventory summary' });
    expect(summary).toHaveTextContent('0 sites');
    expect(summary).toHaveTextContent('Discrepancies');
    expect(screen.getByText(/Negative balance — missing delivery or unlogged transfer/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reconcile Count' })).toBeInTheDocument();
  });

  it('allows managers/admins to edit or delete manual ledger entries (and paired transfers atomically) while keeping auto logs read-only and operators blocked', async () => {
    const user = userEvent.setup();
    const ledgerMovements: ConsumableMovementRow[] = [
      ...MOVEMENTS,
      {
        id: 'mv-auto-1',
        organization_id: 'org-1',
        item_id: 'item-cl',
        site_name: 'Well 4 BAR',
        movement_type: 'activity_usage',
        quantity_delta: -5,
        movement_date: '2026-11-22',
        activity_id: 'act-1',
        reference_no: null,
        notes: 'Chlorine Refill',
        created_by: 'u-op',
        created_at: '2026-11-22T06:00:00Z',
      },
      {
        id: 'mv-px-out',
        organization_id: 'org-1',
        item_id: 'item-cl',
        site_name: 'Pavia Plant',
        movement_type: 'transfer_out',
        quantity_delta: -45,
        movement_date: '2026-11-23',
        activity_id: null,
        transfer_group_id: 'grp-px-1',
        reference_no: 'XFER-9',
        notes: 'Transferred to Wakeboard Plant [1 × 45 kg drum]',
        created_by: 'u-mgr',
        created_at: '2026-11-23T06:00:00Z',
      },
      {
        id: 'mv-px-in',
        organization_id: 'org-1',
        item_id: 'item-cl',
        site_name: 'Wakeboard Plant',
        movement_type: 'transfer_in',
        quantity_delta: 45,
        movement_date: '2026-11-23',
        activity_id: null,
        transfer_group_id: 'grp-px-1',
        reference_no: 'XFER-9',
        notes: 'Transferred from Pavia Plant [1 × 45 kg drum]',
        created_by: 'u-mgr',
        created_at: '2026-11-23T06:00:00Z',
      },
    ];

    // Operators see no edit/delete controls in ledger
    const { unmount } = render(
      <InventoryManager
        orgId="org-1"
        userId="u-op"
        today="2026-12-03"
        canManage={false}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialMovements={ledgerMovements}
        savedSiteNames={['Well 4 BAR', 'Pavia Plant', 'Wakeboard Plant']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar', 'u-op': 'Operator One' }}
      />,
    );
    await user.click(screen.getByRole('tab', { name: /Movement Ledger/i }));
    expect(screen.queryByRole('button', { name: /Edit/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete/i })).not.toBeInTheDocument();
    unmount();

    // Managers can edit single-site manual entry and delete paired transfers atomically
    movementUpdateSelectMock.mockResolvedValueOnce({
      data: [
        {
          ...MOVEMENTS[1],
          quantity_delta: 25,
          notes: 'Gasoline delivery [Correction: Typo on DR]',
        },
      ],
      error: null,
    });
    movementDeleteSelectMock.mockResolvedValueOnce({
      data: [ledgerMovements[3], ledgerMovements[4]] as unknown as Record<string, unknown>[],
      error: null,
    });

    render(
      <InventoryManager
        orgId="org-1"
        userId="u-mgr"
        today="2026-12-03"
        canManage={true}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialMovements={ledgerMovements}
        savedSiteNames={['Well 4 BAR', 'Pavia Plant', 'Wakeboard Plant']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar', 'u-op': 'Operator One' }}
      />,
    );

    await user.click(screen.getByRole('tab', { name: /Movement Ledger/i }));
    expect(screen.getAllByText('Auto · Edit in Log').length).toBeGreaterThan(0);

    // Edit manual Gasoline delivery (15 L -> 25 L)
    const editButtons = screen.getAllByRole('button', { name: 'Edit movement at Well 4 BAR' });
    await user.click(editButtons[editButtons.length - 1]);
    const editDialog = await screen.findByRole('dialog', { name: 'Edit manual stock movement' });
    const qtyInput = within(editDialog).getByLabelText('Edit Quantity');
    await user.clear(qtyInput);
    await user.type(qtyInput, '25');
    await user.type(within(editDialog).getByLabelText('Correction Reason'), 'Typo on DR');
    await user.click(within(editDialog).getByRole('button', { name: 'Save Correction' }));

    await waitFor(() => expect(movementUpdateCalls.length).toBe(1));
    expect(movementUpdateCalls[0]).toEqual({
      id: 'mv-2',
      activityNull: true,
      payload: expect.objectContaining({
        quantity_delta: 25,
        notes: 'Gasoline delivery [Correction: Typo on DR]',
      }),
    });
    expect(screen.getAllByText('+25 L').length).toBeGreaterThan(0);

    // Delete paired transfer atomically by transfer_group_id
    const deleteXferBtns = screen.getAllByRole('button', { name: 'Delete transfer at Wakeboard Plant' });
    await user.click(deleteXferBtns[0]);
    const delDialog = await screen.findByRole('dialog', { name: 'Delete manual stock movement' });
    expect(within(delDialog).getByText(/remove BOTH the Transfer Out and Transfer In legs/i)).toBeInTheDocument();
    await user.click(within(delDialog).getByRole('button', { name: 'Delete Transfer Legs' }));

    await waitFor(() => expect(movementDeleteCalls.length).toBe(1));
    expect(movementDeleteCalls[0]).toEqual({
      col: 'transfer_group_id',
      val: 'grp-px-1',
      activityNull: true,
    });

    // Verify site balances updated accordingly (Gasoline at Well 4 BAR is now 25 L; Wakeboard/Pavia back to 0)
    await user.click(screen.getByRole('tab', { name: /Stock by Site/i }));
    expect(screen.getByText('25 L')).toBeInTheDocument();
  });

  it('renders enriched movement notes cleanly and strips legacy "Auto from " prefixes in Movement Ledger', async () => {
    const user = userEvent.setup();
    const noteMovements: ConsumableMovementRow[] = [
      {
        ...MOVEMENTS[0],
        id: 'mv-bf-enriched',
        site_name: 'Pavia Plant',
        activity_id: 'act-bf-1',
        movement_type: 'activity_usage',
        quantity_delta: -2,
        notes: 'Bag Filter Replacement · BF1, BF2 (5 µm · 2 new)',
      },
      {
        ...MOVEMENTS[0],
        id: 'mv-cl-legacy',
        site_name: 'Pavia Plant',
        activity_id: 'act-cl-1',
        movement_type: 'activity_usage',
        quantity_delta: -3,
        notes: 'Auto from Chlorine Refill log',
      },
      {
        ...MOVEMENTS[0],
        id: 'mv-bf-legacy',
        site_name: 'Pavia Plant',
        activity_id: 'act-bf-2',
        movement_type: 'activity_usage',
        quantity_delta: -1,
        notes: 'Auto from Bag Filter Replacement (5 um, New: 1, Washed: 0)',
      },
    ];

    render(
      <InventoryManager
        orgId="org-1"
        userId="u-mgr"
        today="2026-12-03"
        canManage={false}
        inventoryTableReady={true}
        initialItems={ITEMS}
        initialMovements={noteMovements}
        savedSiteNames={['Pavia Plant']}
        userNameById={{ 'u-mgr': 'Kevin Vilbar' }}
      />,
    );

    await user.click(screen.getByRole('tab', { name: /Movement Ledger/i }));
    const ledgerTable = screen.getByRole('table');
    expect(within(ledgerTable).getByText('Bag Filter Replacement · BF1, BF2 (5 µm · 2 new)')).toBeInTheDocument();
    expect(within(ledgerTable).getByText('Chlorine Refill')).toBeInTheDocument();
    expect(within(ledgerTable).getByText('Bag Filter Replacement (5 µm · 1 new)')).toBeInTheDocument();
    expect(within(ledgerTable).queryByText(/Auto from /i)).not.toBeInTheDocument();
  });
});
