import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const OPERATORS = [
  { id: 'op-1', full_name: 'Juan Dela Cruz' },
  { id: 'op-2', full_name: 'Maria Santos' },
];

const AREAS = [
  { id: 'area-bar', code: 'BAR', name: 'Sta. Barbara' },
  { id: 'area-prr', code: 'PRR', name: 'Pavia Resort' },
];

const PASTE = 'JO-1001\t001002003004\nJO-1002\tBARSO2\nJO-1003\tBAR009\nJO-1001\t001002003006\nJO-1004\t';

function setup() {
  const onCreated = vi.fn();
  const onBannerMsg = vi.fn();
  const onClose = vi.fn();
  render(
    <BulkJobOrderModal
      orgId="org-1"
      userId="user-1"
      userSignatureData={null}
      stationAreas={AREAS}
      operators={OPERATORS}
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

  it('groups rows by area, assigns crew per area & per row, and passes RPC options', async () => {
    const user = userEvent.setup();
    const { onCreated, onBannerMsg } = setup();
    createMock.mockImplementation(async (_c: unknown, rows: Record<string, unknown>[]) => ({
      created: rows.map((r, i) => ({ id: `jo-${i}`, ...r }) as unknown as JobOrderRow),
      failed: [],
    }));

    expect(screen.getByRole('button', { name: 'Check list' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Paste rows from Excel/i), { target: { value: PASTE } });
    fireEvent.change(screen.getByLabelText(/Batch label/i), { target: { value: 'Morning BAR' } });
    await user.click(screen.getByRole('button', { name: 'Check list' }));

    expect(await screen.findByText('3 ready')).toBeInTheDocument();
    expect(screen.getByText('2 will be skipped')).toBeInTheDocument();
    expect(screen.getByText(/Same JO number as row 1/)).toBeInTheDocument();
    expect(screen.getByText(/Account number is missing/)).toBeInTheDocument();
    expect(screen.getByText(/Phase 002 · Block 003 Lot 004/)).toBeInTheDocument();

    // Area sections exist for BAR and Unassigned Area
    expect(screen.getByRole('region', { name: /BAR · Sta\. Barbara/i })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Unassigned Area/i })).toBeInTheDocument();

    // Assign Juan Dela Cruz to BAR area crew
    const barCrewGroup = screen.getByRole('group', { name: 'Crew for BAR' });
    await user.click(within(barCrewGroup).getByRole('button', { name: 'Juan Dela Cruz' }));

    // Override JO-1003 within BAR to Maria Santos (removing Juan Dela Cruz)
    await user.click(screen.getByRole('button', { name: 'Fieldman for JO-1003' }));
    const overrideGroup = screen.getByRole('group', { name: 'Override fieldman for JO-1003' });
    await user.click(within(overrideGroup).getByRole('button', { name: 'Juan Dela Cruz' }));
    await user.click(within(overrideGroup).getByRole('button', { name: 'Maria Santos' }));

    await user.click(screen.getByRole('button', { name: 'Create 3 job orders' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));

    const inserted = createMock.mock.calls[0][1] as Record<string, unknown>[];
    expect(createMock.mock.calls[0][2]).toEqual({ activityType: 'disconnection', batchLabel: 'Morning BAR' });
    const byJo = new Map(inserted.map((r) => [r.jo_number, r]));
    expect(byJo.get('JO-1001')?.area_code_id).toBeNull();
    expect(byJo.get('JO-1001')?.assigned_operator_ids).toEqual([]);
    expect(byJo.get('JO-1002')?.area_code_id).toBe('area-bar');
    expect(byJo.get('JO-1002')?.assigned_operator_ids).toEqual(['op-1']);
    expect(byJo.get('JO-1003')?.area_code_id).toBe('area-bar');
    expect(byJo.get('JO-1003')?.assigned_operator_ids).toEqual(['op-2']);

    expect(await screen.findByText('3 created')).toBeInTheDocument();
    expect(onCreated).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ jo_number: 'JO-1001' })]));
    expect(onBannerMsg).toHaveBeenCalledWith(expect.stringContaining('Created 3 disconnection job orders'));
  });

  it('explains who can see assigned job orders only once someone is assigned', async () => {
    const user = userEvent.setup();
    setup();
    fireEvent.change(screen.getByLabelText(/Paste rows from Excel/i), { target: { value: PASTE } });
    await user.click(screen.getByRole('button', { name: 'Check list' }));
    await screen.findByText('3 ready');
    expect(screen.queryByRole('note')).not.toBeInTheDocument();

    const barCrewGroup = screen.getByRole('group', { name: 'Crew for BAR' });
    await user.click(within(barCrewGroup).getByRole('button', { name: 'Juan Dela Cruz' }));
    expect(screen.getByRole('note')).toHaveTextContent(/visible only to the assigned fieldmen/i);
    expect(screen.getByRole('note')).toHaveTextContent(/one summary notification/i);
  });

  it('honours an explicit Delimiter selection in the input step', async () => {
    const user = userEvent.setup();
    setup();
    await user.selectOptions(screen.getByLabelText('Delimiter'), ';');
    fireEvent.change(screen.getByLabelText(/Paste rows from Excel/i), {
      target: { value: 'jo;account;site\nJO-77;PRR001;Village 1' },
    });
    await user.click(screen.getByRole('button', { name: 'Check list' }));
    expect(await screen.findByText('Semicolon (;)')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /PRR · Pavia Resort/i })).toBeInTheDocument();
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
