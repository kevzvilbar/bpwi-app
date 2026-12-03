import { fireEvent, render, screen, within } from '@testing-library/react';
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
    localStorage.clear();
    mockPathname = '/field';
    window.history.replaceState(null, '', '/field');
  });

  it('renders Field Workspace (5 bottom tabs including PM Plan & Inventory + sidebar/drawer field sections) for operators', async () => {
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

    const sidebarNav = screen.getByRole('navigation', { name: 'Main navigation' });
    const bottomNav = screen.getByRole('navigation', { name: 'Bottom navigation' });
    expect(bottomNav.querySelectorAll('a')).toHaveLength(5);
    expect(bottomNav).toHaveAttribute('data-cols', '5');
    expect(within(bottomNav).getByRole('link', { name: 'PM Plan' })).toBeInTheDocument();
    expect(within(bottomNav).getByRole('link', { name: 'Inventory' })).toBeInTheDocument();

    expect(within(sidebarNav).getByText('Field Work')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Reference & Assets')).toBeInTheDocument();
    expect(within(sidebarNav).queryByText('Administration')).not.toBeInTheDocument();
    expect(within(sidebarNav).queryByText('Water Loss Tabulation')).not.toBeInTheDocument();

    const collapseBtn = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseBtn);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const drawer = screen.getByRole('dialog', { name: 'App menu' });
    expect(within(drawer).getByText('Field Work')).toBeInTheDocument();
    expect(within(drawer).getByText('Reference & Assets')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'App menu' })).not.toBeInTheDocument();
  });

  it('renders Operations Hub (5 bottom tabs + all 5 domain sidebar groups) for admins', async () => {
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

    const sidebarNav = screen.getByRole('navigation', { name: 'Main navigation' });
    const bottomNav = screen.getByRole('navigation', { name: 'Bottom navigation' });
    expect(bottomNav.querySelectorAll('a')).toHaveLength(5);
    expect(bottomNav).toHaveAttribute('data-cols', '5');

    expect(within(sidebarNav).getByText('Schedule & Field')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Dispatch & Monitoring')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Analytics & Reports')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Assets & Inventory')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Administration')).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Water Loss Tabulation' })).toHaveAttribute('aria-current', 'page');
    expect(within(sidebarNav).getByText('2 pending')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('3 pending')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const drawer = screen.getByRole('dialog', { name: 'App menu' });
    expect(within(drawer).getByText('Operations Hub')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Water Loss Tabulation' })).toHaveAttribute('aria-current', 'page');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'App menu' })).not.toBeInTheDocument();
  });

  it('shows manager management items without admin-only setup or schedule generation', () => {
    mockPathname = '/reports';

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

    const sidebarNav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(sidebarNav).getByText('Management')).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Generate Employee Report' })).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Employee KPIs & Fuel' })).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Water Loss Tabulation' })).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Change Requests' })).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Org Chart (Heads & Up)' })).toBeInTheDocument();
    expect(within(sidebarNav).queryByRole('link', { name: /Operators, Users & Setup/i })).not.toBeInTheDocument();
    expect(within(sidebarNav).queryByRole('link', { name: 'Generate Schedule' })).not.toBeInTheDocument();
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
