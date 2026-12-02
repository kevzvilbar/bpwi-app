import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Nav from '@/components/Nav';

let mockPathname = '/field';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

vi.mock('@/components/NotificationBell', () => ({
  default: () => <div data-testid="notification-bell" />,
}));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    auth: { signOut: vi.fn().mockResolvedValue({}) },
    from: () => ({ update: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }) }),
  }),
}));

vi.mock('@/lib/offline-queue', () => ({
  clearOfflineQueues: vi.fn().mockResolvedValue(undefined),
  describeSignOutOfflineWarning: vi.fn(() => ''),
  getOfflineWorkSummary: vi.fn().mockResolvedValue({ total: 0, activities: 0, reports: 0, mutations: 0 }),
}));

const baseProps = {
  userId: 'u-1',
  userName: 'Test User',
  orgId: 'org-1',
  orgName: 'BP Waterworks, Inc.',
  appTitle: 'Plant Ops',
  canEdit: false,
  hasUser: true,
};

describe('Nav role-based workspaces', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/field';
    window.history.replaceState(null, '', '/field');
  });

  it('renders Field Workspace (4 primary tabs + field drawer sections) for operators', async () => {
    const user = userEvent.setup();
    render(
      <Nav
        {...baseProps}
        role="operator"
        isAdmin={false}
        canGenerate={false}
        canApprove={false}
        canVerifyActivity={false}
      />,
    );

    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' });
    const bottomNav = screen.getByRole('navigation', { name: 'Bottom navigation' });
    expect(desktopNav.querySelectorAll('a')).toHaveLength(4);
    expect(bottomNav.querySelectorAll('a')).toHaveLength(4);
    expect(bottomNav).toHaveAttribute('data-cols', '4');

    expect(screen.queryByRole('link', { name: 'Inventory' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(screen.getByText('Field Workspace')).toBeInTheDocument();
    expect(screen.getByText('Field Work')).toBeInTheDocument();
    expect(screen.getByText('Reference & Assets')).toBeInTheDocument();
    expect(screen.queryByText('Administration')).not.toBeInTheDocument();
    expect(screen.queryByText('Water Loss Tabulation')).not.toBeInTheDocument();
  });

  it('renders Operations Hub (5 primary tabs + all 5 domain drawer groups) for admins', async () => {
    mockPathname = '/activities';
    window.history.replaceState(null, '', '/activities?tab=water-loss');
    const user = userEvent.setup();

    render(
      <Nav
        {...baseProps}
        role="admin"
        canEdit={true}
        isAdmin={true}
        canGenerate={true}
        canApprove={true}
        canVerifyActivity={true}
        pendingUsersCount={2}
        pendingRequestsCount={3}
        pendingReportsCount={4}
      />,
    );

    const desktopNav = screen.getByRole('navigation', { name: 'Main navigation' });
    const bottomNav = screen.getByRole('navigation', { name: 'Bottom navigation' });
    expect(desktopNav.querySelectorAll('a')).toHaveLength(5);
    expect(bottomNav.querySelectorAll('a')).toHaveLength(5);
    expect(bottomNav).toHaveAttribute('data-cols', '5');
    expect(screen.getByRole('link', { name: 'Inventory' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(screen.getByText('Operations Hub')).toBeInTheDocument();
    expect(screen.getByText('Schedule & Field')).toBeInTheDocument();
    expect(screen.getByText('Dispatch & Monitoring')).toBeInTheDocument();
    expect(screen.getByText('Analytics & Reports')).toBeInTheDocument();
    expect(screen.getByText('Assets & Inventory')).toBeInTheDocument();
    expect(screen.getByText('Administration')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Water Loss Tabulation' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('2 pending')).toBeInTheDocument();
    expect(screen.getByText('3 pending')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'App menu' })).not.toBeInTheDocument();
  });

  it('shows manager management items without admin-only setup or schedule generation', async () => {
    mockPathname = '/reports';
    const user = userEvent.setup();

    render(
      <Nav
        {...baseProps}
        role="manager"
        isAdmin={false}
        canGenerate={false}
        canApprove={false}
        canVerifyActivity={true}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(screen.getByText('Management')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Generate Employee Report' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Employee KPIs & Fuel' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Water Loss Tabulation' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change Requests' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Org Chart (Heads & Up)' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Operators, Users & Setup/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Generate Schedule' })).not.toBeInTheDocument();
  });

  it('hides Nav completely on /login', () => {
    mockPathname = '/login';
    const { container } = render(
      <Nav
        {...baseProps}
        role="operator"
        isAdmin={false}
        canGenerate={false}
        canApprove={false}
        canVerifyActivity={false}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
