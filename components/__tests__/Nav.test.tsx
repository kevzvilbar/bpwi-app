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
    expect(within(sidebarNav).queryByText('Operators, Users & Setup')).not.toBeInTheDocument();

    const collapseBtn = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseBtn);
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');

    await user.click(screen.getByRole('button', { name: /open menu/i }));
    const drawer = screen.getByRole('dialog', { name: 'App menu' });
    expect(within(drawer).getByText('Field Work')).toBeInTheDocument();
    expect(within(drawer).getByText('Reference & Assets')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'App menu' })).not.toBeInTheDocument();
  });

  it('filters only available pages and clears the search when the drawer reopens', async () => {
    const user = userEvent.setup();
    render(<Nav {...baseProps} role="operator" isAdmin={false} canGenerate={false} canApprove={false} canVerifyActivity={false} />);
    const open = () => user.click(screen.getByRole('button', { name: /open menu/i }));
    await open();
    const menu = within(screen.getByRole('dialog', { name: 'App menu' }));
    const filter = menu.getByRole('searchbox', { name: 'Filter pages' });
    await user.type(filter, 'pAVia');
    expect(menu.getByRole('link')).toHaveAttribute('href', '/pavia-plant');
    await user.click(menu.getByRole('button', { name: 'Clear' }));
    expect(menu.getByRole('link', { name: 'Schedule' })).toBeVisible();
    await user.type(filter, 'operators');
    expect(menu.getByRole('status')).toHaveTextContent('No matching pages');
    await user.click(menu.getByRole('button', { name: 'Close menu' }));
    await open();
    expect(screen.getByRole('searchbox', { name: 'Filter pages' })).toHaveValue('');
  });

  it('renders Operations Hub (5 bottom tabs with Sites + 4 domain sidebar groups) for admins', async () => {
    mockPathname = '/analytics';
    window.history.replaceState(null, '', '/analytics?tab=water-loss');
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
    expect(within(bottomNav).getByRole('link', { name: 'Sites' })).toHaveAttribute('href', '/sites');
    expect(within(bottomNav).queryByRole('link', { name: 'Standby' })).not.toBeInTheDocument();

    expect(within(sidebarNav).getByText('Daily Operations')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Assets & Maintenance')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Reports & Analytics')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('Team & Setup')).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Analytics' })).toHaveAttribute('aria-current', 'page');
    expect(within(sidebarNav).getByText('2 pending')).toBeInTheDocument();
    expect(within(sidebarNav).getByText('3 pending')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /open menu/i }));
    const drawer = screen.getByRole('dialog', { name: 'App menu' });
    expect(within(drawer).getByText('Operations Hub')).toBeInTheDocument();
    expect(within(drawer).getByRole('link', { name: 'Analytics' })).toHaveAttribute('aria-current', 'page');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'App menu' })).not.toBeInTheDocument();
  });

  it('shows manager items under Team & Setup without admin-only setup or schedule generation', () => {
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
    expect(within(sidebarNav).getByText('Team & Setup')).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Activities' })).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Analytics' })).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Change Requests' })).toBeInTheDocument();
    expect(within(sidebarNav).getByRole('link', { name: 'Org Chart' })).toBeInTheDocument();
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

  it('shortens legacy Operations & Plant Schedule title and moves the role badge into the account menu', async () => {
    mockPathname = '/activities';
    const user = userEvent.setup();
    render(
      <Nav
        {...baseProps}
        appTitle="Operations & Plant Schedule"
        userName="Kevin Vilbar"
        role="manager"
        isAdmin={false}
        canGenerate={false}
        canApprove={false}
        canVerifyActivity={true}
      />,
    );

    expect(screen.getAllByText('Plant Operations').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Operations & Plant Schedule')).not.toBeInTheDocument();

    const accountBtn = screen.getByRole('button', { name: /account menu/i });
    await user.click(accountBtn);
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('dept head')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Dark Mode/i })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Sign out/i })).toBeInTheDocument();
  });

  it('renders crisp page titles and initials avatar in the mobile header, with admin branding moved into the drawer', async () => {
    mockPathname = '/activities';
    const user = userEvent.setup();
    render(
      <Nav
        {...baseProps}
        appTitle="Plant Operations"
        userName="Kevin Vilbar"
        role="admin"
        canEdit={true}
        isAdmin={true}
        canGenerate={true}
        canApprove={true}
        canVerifyActivity={true}
        pendingUsersCount={2}
      />,
    );

    const banner = screen.getByRole('banner');
    expect(within(banner).getByText('Activities')).toBeInTheDocument();
    const avatarBtn = within(banner).getByRole('button', { name: /open menu/i });
    // Initials are drawn from data-initials by CSS so they are not part of the button's visible text (name-in-label).
    expect(avatarBtn.querySelector('[data-initials="KV"]')).not.toBeNull();
    expect(avatarBtn).toHaveAccessibleName(/^KV, open menu, 2 pending$/);
    expect(within(banner).queryByRole('button', { name: /Edit app title/i })).not.toBeInTheDocument();

    await user.click(avatarBtn);
    const drawer = screen.getByRole('dialog', { name: 'App menu' });
    expect(within(drawer).getByRole('button', { name: /Edit App Title & Company/i })).toBeInTheDocument();
  });
});
