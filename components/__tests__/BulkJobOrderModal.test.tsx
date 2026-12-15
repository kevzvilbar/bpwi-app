import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BulkJobOrderModal from '@/components/activities/BulkJobOrderModal';
import type { JobOrderRow } from '@/lib/activity-types';

const precheckMock = vi.fn();
const createMock = vi.fn();

vi.mock('@/lib/supabase/client', () => ({ supabaseBrowser: () => ({}) }));
vi.mock('@/lib/job-order-bulk-api', () => ({
  precheckBulkJobOrders: (...args: unknown[]) => precheckMock(...args),
  createJobOrdersBulk: (...args: unknown[]) => createMock(...args),
}));

const PASTE = 'JO-1001\t001002003004\nJO-1002\tBARSO2\nJO-1001\t001002003006\nJO-1004\t';

function setup() {
  const onCreated = vi.fn();
  const onBannerMsg = vi.fn();
  const onClose = vi.fn();
  render(
    <BulkJobOrderModal
      orgId="org-1"
      userId="user-1"
      userSignatureData={null}
      stationAreas={[{ id: 'a1', code: 'PRR', name: 'Pavia' }]}
      onClose={onClose}
      onCreated={onCreated}
      onBannerMsg={onBannerMsg}
    />,
  );
  return { onCreated, onBannerMsg, onClose };
}

describe('BulkJobOrderModal', () => {
  beforeEach(() => {
    precheckMock.mockReset();
    createMock.mockReset();
    precheckMock.mockResolvedValue({
      data: { existingJoNumbers: new Set<string>(), openAccountKeys: new Set<string>() },
      error: null,
    });
  });
  afterEach(() => cleanup());

  it('previews ready and skipped rows, then creates only the valid ones', async () => {
    const user = userEvent.setup();
    const { onCreated, onBannerMsg } = setup();
    createMock.mockImplementation(async (_c: unknown, rows: Record<string, unknown>[]) => ({
      created: rows.map((r, i) => ({ id: `jo-${i}`, ...r }) as unknown as JobOrderRow),
      failed: [],
    }));

    expect(screen.getByRole('button', { name: 'Check list' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Paste rows from Excel/i), { target: { value: PASTE } });
    await user.click(screen.getByRole('button', { name: 'Check list' }));

    expect(await screen.findByText('2 ready')).toBeInTheDocument();
    expect(screen.getByText('2 will be skipped')).toBeInTheDocument();
    expect(screen.getByText(/Same JO number as row 1/)).toBeInTheDocument();
    expect(screen.getByText(/Account number is missing/)).toBeInTheDocument();
    // Decoded from the clean 12-character account number.
    expect(screen.getByText(/Phase 002 · Block 003 Lot 004/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create 2 job orders' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    const inserted = createMock.mock.calls[0][1] as Record<string, unknown>[];
    expect(inserted.map((r) => r.jo_number)).toEqual(['JO-1001', 'JO-1002']);
    expect(inserted.every((r) => r.activity_type === 'disconnection' && r.created_by === 'user-1')).toBe(true);
    expect(await screen.findByText('2 created')).toBeInTheDocument();
    expect(onCreated).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ jo_number: 'JO-1001' })]));
    expect(onBannerMsg).toHaveBeenCalledWith(expect.stringContaining('Created 2 disconnection job orders'));
  });

  it('blocks JO numbers that already exist in the system', async () => {
    const user = userEvent.setup();
    precheckMock.mockResolvedValue({
      data: { existingJoNumbers: new Set(['JO-1001']), openAccountKeys: new Set<string>() },
      error: null,
    });
    setup();
    fireEvent.change(screen.getByLabelText(/Paste rows from Excel/i), { target: { value: 'JO-1001\tA1\tPh 1\t1\t1' } });
    await user.click(screen.getByRole('button', { name: 'Check list' }));
    expect(await screen.findByText(/JO number already exists/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create 0 job orders/ })).toBeDisabled();
  });

  it('shows the failed rows when some inserts are rejected', async () => {
    const user = userEvent.setup();
    createMock.mockResolvedValue({ created: [], failed: [{ joNumber: 'JO-9', error: 'JO number already exists' }] });
    setup();
    fireEvent.change(screen.getByLabelText(/Paste rows from Excel/i), { target: { value: 'JO-9\tA9\tPh 1\t1\t1' } });
    await user.click(screen.getByRole('button', { name: 'Check list' }));
    await user.click(await screen.findByRole('button', { name: 'Create 1 job order' }));
    expect(await screen.findByText('1 failed')).toBeInTheDocument();
    expect(screen.getByText(/✕ JO number already exists/)).toBeInTheDocument();
  });

  it('shows an error instead of previewing when the existing-job-order check fails', async () => {
    const user = userEvent.setup();
    precheckMock.mockResolvedValue({ data: null, error: 'network down' });
    setup();
    fireEvent.change(screen.getByLabelText(/Paste rows from Excel/i), { target: { value: 'JO-1\tA1' } });
    await user.click(screen.getByRole('button', { name: 'Check list' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('network down');
    expect(screen.queryByText(/ready/)).not.toBeInTheDocument();
  });
});
