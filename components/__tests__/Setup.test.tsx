import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Setup from '@/components/Setup';
import type { SetupOp } from '@/components/SetupUsersAndAudit';

const updateSingleMock = vi.fn();
const updateEqMock = vi.fn(() => ({ select: () => ({ single: updateSingleMock }) }));
const updateMock = vi.fn(() => ({ eq: updateEqMock }));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table === 'operators') {
        return {
          update: updateMock,
          insert: () => ({ select: () => ({ single: updateSingleMock }) }),
          delete: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
        };
      }
      return {
        select: () => ({ order: () => ({ limit: vi.fn().mockResolvedValue({ data: [], error: null }) }) }),
      };
    },
  }),
}));

const OPS: SetupOp[] = [
  {
    id: 'op-1',
    full_name: 'Alice Santos',
    position: 'Plant Operator',
    phone_number: '09171111111',
    default_station: 'Pavia Plant',
    department_head_id: null,
    sort_order: 1,
    is_active: true,
  },
  {
    id: 'op-2',
    full_name: 'Bruno Reyes',
    position: 'Well Tender',
    phone_number: '09172222222',
    default_station: 'Well 3',
    department_head_id: null,
    sort_order: 2,
    is_active: false,
  },
];

describe('Setup read-first operator directory & SlideOver drawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders 1-based read-first operator rows without always-editable inputs, and filters by search/status', async () => {
    const user = userEvent.setup();
    render(
      <Setup
        operators={OPS}
        shifts={[]}
        areas={[]}
        users={[]}
        orgId="org-1"
        isAdmin={true}
        error=""
      />,
    );

    const table = screen.getByRole('table');
    expect(within(table).getByText('#1')).toBeInTheDocument();
    expect(within(table).getByText('#2')).toBeInTheDocument();
    expect(within(table).getByText('Alice Santos')).toBeInTheDocument();
    expect(within(table).getByText('Bruno Reyes')).toBeInTheDocument();
    expect(within(table).queryByRole('textbox')).not.toBeInTheDocument();

    // Active rows show Deactivate (not Delete); inactive rows show Reactivate and Delete.
    const row1 = within(table).getByText('Alice Santos').closest('tr')!;
    expect(within(row1).getByRole('button', { name: 'Deactivate' })).toBeInTheDocument();
    expect(within(row1).queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();

    const row2 = within(table).getByText('Bruno Reyes').closest('tr')!;
    expect(within(row2).getByRole('button', { name: 'Reactivate' })).toBeInTheDocument();
    expect(within(row2).getByRole('button', { name: 'Delete' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Active (1)' }));
    expect(within(table).getByText('Alice Santos')).toBeInTheDocument();
    expect(within(table).queryByText('Bruno Reyes')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'All (2)' }));
    await user.type(screen.getByLabelText('Filter operators'), 'Bruno');
    expect(within(table).queryByText('Alice Santos')).not.toBeInTheDocument();
    expect(within(table).getByText('Bruno Reyes')).toBeInTheDocument();
  });

  it('opens SlideOver on Edit, saves changes, and deactivates active operators directly', async () => {
    const user = userEvent.setup();
    const updatedRow: SetupOp = { ...OPS[0], full_name: 'Alice M. Santos' };
    updateSingleMock.mockResolvedValueOnce({ data: updatedRow, error: null });

    render(
      <Setup
        operators={OPS}
        shifts={[]}
        areas={[]}
        users={[]}
        orgId="org-1"
        isAdmin={true}
        error=""
      />,
    );

    const table = screen.getByRole('table');
    const row1 = within(table).getByText('Alice Santos').closest('tr')!;
    await user.click(within(row1).getByRole('button', { name: 'Edit' }));

    const dialog = screen.getByRole('dialog', { name: 'Edit Operator' });
    const nameInput = within(dialog).getByLabelText('Full name *');
    await user.clear(nameInput);
    await user.type(nameInput, 'Alice M. Santos');
    await user.click(within(dialog).getByRole('button', { name: 'Save Operator' }));

    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(within(table).getByText('Alice M. Santos')).toBeInTheDocument();

    updateSingleMock.mockResolvedValueOnce({ data: { ...updatedRow, is_active: false }, error: null });
    const updatedRowEl = within(table).getByText('Alice M. Santos').closest('tr')!;
    await user.click(within(updatedRowEl).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(updateMock).toHaveBeenCalledTimes(2));
  });

  it('groups Setup into People, Scheduling, and Access & Audit, renames Audit Log, and links Gensets to Sites', async () => {
    const user = userEvent.setup();
    render(
      <Setup
        operators={OPS}
        shifts={[]}
        areas={[]}
        users={[]}
        orgId="org-1"
        isAdmin={true}
        error=""
      />,
    );

    expect(screen.getByRole('link', { name: 'Sites & Gensets' })).toHaveAttribute('href', '/sites?tab=gensets');
    const groups = screen.getByRole('tablist', { name: 'Setup groups' });
    expect(within(groups).getByRole('tab', { name: 'People' })).toBeInTheDocument();
    expect(within(groups).getByRole('tab', { name: 'Scheduling' })).toBeInTheDocument();
    expect(within(groups).getByRole('tab', { name: 'Access & Audit' })).toBeInTheDocument();

    expect(screen.queryByRole('tab', { name: /Gensets/i })).not.toBeInTheDocument();

    await user.click(within(groups).getByRole('tab', { name: 'Scheduling' }));
    const schedTabs = screen.getByRole('tablist', { name: 'Setup sections' });
    expect(within(schedTabs).getByRole('tab', { name: /Shift types/i })).toBeInTheDocument();
    expect(within(schedTabs).getByRole('tab', { name: /Areas & leave/i })).toBeInTheDocument();
    expect(within(schedTabs).getByRole('tab', { name: /Holidays/i })).toBeInTheDocument();

    await user.click(within(groups).getByRole('tab', { name: 'Access & Audit' }));
    const accessTabs = screen.getByRole('tablist', { name: 'Setup sections' });
    expect(within(accessTabs).getByRole('tab', { name: /Users & roles/i })).toBeInTheDocument();
    expect(within(accessTabs).getByRole('tab', { name: /Audit Log/i })).toBeInTheDocument();
    expect(within(accessTabs).queryByRole('tab', { name: /Activity log/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Sign-Up Access & Domain Allowlist/i)).toBeInTheDocument();
  });
});
