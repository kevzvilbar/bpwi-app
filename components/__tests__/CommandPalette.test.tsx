import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CommandPalette from '@/components/CommandPalette';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
}));

const INITIAL_INDEX = {
  operators: [
    { id: 'op-1', full_name: 'Juan Dela Cruz', position: 'Senior Operator', default_station: 'PL' },
  ],
  sites: [
    { name: 'Well 4 BAR', stationCode: 'FD' },
    { name: 'Pavia Plant', stationCode: 'PL' },
  ],
  jobOrders: [
    {
      id: 'jo-1',
      jo_number: 'JO-202612-004',
      title: 'Check Pressure Gauge',
      site_or_well: 'Well 4 BAR',
      status: 'pending',
      priority: 'high',
    },
  ],
};

describe('CommandPalette', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filters sites, job orders, operators, and actions and navigates with keyboard Enter', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <CommandPalette
        open={true}
        onClose={onClose}
        role="admin"
        isAdmin={true}
        canApprove={true}
        canGenerate={true}
        canVerifyActivity={true}
        initialIndex={INITIAL_INDEX}
      />,
    );

    const searchInput = screen.getByRole('searchbox', { name: /Search sites, operators, job orders, and actions/i });
    await user.type(searchInput, 'Well 4');

    expect(screen.getByRole('option', { name: /Well 4 BAR Station FD/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /JO-202612-004/i })).toBeInTheDocument();

    // Move down to second result (Job Order) and press Enter
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledWith('/activities?tab=job-orders');
  });

  it('closes on Escape and searches operators cleanly', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <CommandPalette
        open={true}
        onClose={onClose}
        role="manager"
        isAdmin={false}
        canApprove={true}
        canGenerate={false}
        canVerifyActivity={true}
        initialIndex={INITIAL_INDEX}
      />,
    );

    const searchInput = screen.getByRole('searchbox', { name: /Search sites, operators, job orders, and actions/i });
    expect(searchInput).toHaveAttribute('placeholder', 'Search wells, people, jobs');
    await user.type(searchInput, 'Juan');
    await user.click(screen.getByRole('option', { name: /Juan Dela Cruz/i }));

    expect(pushMock).toHaveBeenCalledWith('/activities?op=op-1');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
