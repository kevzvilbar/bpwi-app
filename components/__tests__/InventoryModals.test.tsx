import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConsumableItemRow } from '@/lib/inventory';

const insertMock = vi.fn();
const selectMock = vi.fn();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: () => ({
      insert: (...args: unknown[]) => {
        insertMock(...args);
        return {
          select: (...sArgs: unknown[]) => selectMock(...sArgs),
        };
      },
    }),
  }),
}));

import { StockMovementModal } from '@/components/InventoryModals';

const ITEMS: ConsumableItemRow[] = [
  {
    id: 'item-cl',
    organization_id: 'org-1',
    code: 'CHLORINE_GRAN',
    name: 'Granular Chlorine',
    category: 'chemical',
    unit: 'kg',
    low_stock_threshold: 45,
    unit_cost: 120,
    is_active: true,
    sort_order: 1,
  },
  {
    id: 'item-diesel',
    organization_id: 'org-1',
    code: 'DIESEL',
    name: 'Diesel Fuel',
    category: 'fuel',
    unit: 'L',
    low_stock_threshold: 100,
    unit_cost: 62,
    is_active: true,
    sort_order: 2,
  },
];

describe('StockMovementModal', () => {
  beforeEach(() => {
    insertMock.mockReset();
    selectMock.mockReset();
  });

  function renderModal(over: Partial<React.ComponentProps<typeof StockMovementModal>> = {}) {
    const onClose = vi.fn();
    const onSaved = vi.fn();
    render(
      <StockMovementModal
        open
        orgId="org-1"
        userId="user-1"
        today="2026-12-10"
        items={ITEMS}
        siteNames={['Well 4 BAR', 'Pavia Plant']}
        currentBalanceBySiteItem={new Map([['well 4 bar::item-cl', 90]])}
        onClose={onClose}
        onSaved={onSaved}
        {...over}
      />,
    );
    return { onClose, onSaved };
  }

  it('rejects a transfer when source and destination sites are identical', async () => {
    const user = userEvent.setup();
    renderModal({ initialAction: 'transfer', initialSite: 'Well 4 BAR', initialItemId: 'item-cl' });

    const destInput = screen.getByLabelText(/To Site \/ Well/i);
    await user.clear(destInput);
    await user.type(destInput, 'Well 4 BAR');

    const qtyInput = screen.getByLabelText(/Quantity/i);
    await user.type(qtyInput, '10');

    await user.click(screen.getByRole('button', { name: /Save Movement/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Source and destination sites must be different/i,
    );
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('rejects count correction when physical count equals current balance', async () => {
    const user = userEvent.setup();
    renderModal({ initialAction: 'adjustment', initialSite: 'Well 4 BAR', initialItemId: 'item-cl' });

    const qtyInput = screen.getByLabelText(/Physical Count/i);
    await user.type(qtyInput, '90');
    await user.click(screen.getByRole('button', { name: /Save Movement/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Physical count already matches the current balance/i,
    );
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('submits a valid stock delivery and calls onSaved + onClose', async () => {
    const user = userEvent.setup();
    const insertedRow = {
      id: 'mov-1',
      organization_id: 'org-1',
      item_id: 'item-cl',
      site_name: 'Well 4 BAR',
      movement_type: 'delivery',
      quantity_delta: 45,
      movement_date: '2026-12-10',
      reference_no: 'DR-100',
      notes: 'Drum refill',
      created_by: 'user-1',
      created_at: '2026-12-10T01:00:00Z',
    };
    selectMock.mockResolvedValue({ data: [insertedRow], error: null });

    const { onClose, onSaved } = renderModal({
      initialAction: 'delivery',
      initialSite: 'Well 4 BAR',
      initialItemId: 'item-cl',
    });

    await user.type(screen.getByLabelText(/Quantity/i), '45');
    await user.type(screen.getByLabelText(/DR \/ Receipt #/i), 'DR-100');
    await user.type(screen.getByLabelText(/^Notes$/i), 'Drum refill');
    await user.click(screen.getByRole('button', { name: /Save Movement/i }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith([insertedRow]);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(insertMock).toHaveBeenCalledTimes(1);
    const [payloads] = insertMock.mock.calls[0];
    expect(payloads[0]).toMatchObject({
      organization_id: 'org-1',
      item_id: 'item-cl',
      site_name: 'Well 4 BAR',
      movement_type: 'delivery',
      quantity_delta: 45,
      reference_no: 'DR-100',
      notes: 'Drum refill',
    });
  });

  it('surfaces database error message without closing modal', async () => {
    const user = userEvent.setup();
    selectMock.mockResolvedValue({ data: null, error: { message: 'RLS permission denied' } });

    const { onClose, onSaved } = renderModal({
      initialAction: 'delivery',
      initialSite: 'Well 4 BAR',
      initialItemId: 'item-diesel',
    });

    await user.type(screen.getByLabelText(/Quantity/i), '50');
    await user.click(screen.getByRole('button', { name: /Save Movement/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('RLS permission denied');
    expect(onSaved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
