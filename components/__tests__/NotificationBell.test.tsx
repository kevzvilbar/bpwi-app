import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NotificationBell from '@/components/NotificationBell';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

const countMock = vi.fn<() => Promise<{ count: number | null; error: { message: string } | null }>>();
const listMock = vi.fn<() => Promise<{ data: unknown[] | null; error: { message: string } | null }>>();
const updateEqMock = vi.fn<() => Promise<{ error: { message: string } | null }>>();
const updateInMock = vi.fn<() => Promise<{ error: { message: string } | null }>>();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table !== 'notifications') throw new Error(`Unexpected table: ${table}`);
      return {
        select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
          if (opts?.head) {
            return { eq: () => countMock() };
          }
          return {
            order: () => ({
              limit: () => listMock(),
            }),
          };
        },
        update: () => ({
          eq: updateEqMock,
          in: updateInMock,
        }),
      };
    },
  }),
}));

const SAMPLE_NOTIFS = [
  {
    id: 'n-1',
    kind: 'info',
    title: 'PM Task Assigned',
    body: 'Wakeboard Well 2 pull-out check',
    href: null,
    is_read: false,
    created_at: '2026-12-05T07:00:00Z',
  },
  {
    id: 'n-2',
    kind: 'info',
    title: 'Report Checked',
    body: 'BPEMS-F-002 signed by Operations Head',
    href: '/reports',
    is_read: false,
    created_at: '2026-12-05T06:30:00Z',
  },
];

describe('NotificationBell error rollback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    countMock.mockResolvedValue({ count: 2, error: null });
    listMock.mockResolvedValue({ data: SAMPLE_NOTIFS, error: null });
    updateEqMock.mockResolvedValue({ error: null });
    updateInMock.mockResolvedValue({ error: null });
  });

  it('rolls back single notification read state and shows alert when update fails', async () => {
    const user = userEvent.setup();
    updateEqMock.mockResolvedValue({ error: { message: 'RLS denied' } });

    render(<NotificationBell hasUser={true} />);

    const bell = await screen.findByRole('button', { name: 'Notifications (2 unread)' });
    await user.click(bell);

    const itemBtn = await screen.findByRole('button', { name: /PM Task Assigned/i });
    await user.click(itemBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not mark notification as read. Please try again.',
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications (2 unread)' })).toBeInTheDocument();
    });
    expect(itemBtn.className).toContain('is-unread');
  });

  it('rolls back all notifications read state and unread count when markAllRead fails', async () => {
    const user = userEvent.setup();
    updateInMock.mockResolvedValue({ error: { message: 'network failure' } });

    render(<NotificationBell hasUser={true} />);

    await user.click(await screen.findByRole('button', { name: 'Notifications (2 unread)' }));
    const markAllBtn = await screen.findByRole('button', { name: 'Mark all read' });
    await user.click(markAllBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not mark all notifications as read. Please try again.',
    );
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Notifications (2 unread)' })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /PM Task Assigned/i }).className).toContain('is-unread');
    expect(screen.getByRole('button', { name: /Report Checked/i }).className).toContain('is-unread');
  });

  it('clears unread badge and navigates when markRead succeeds', async () => {
    const user = userEvent.setup();

    render(<NotificationBell hasUser={true} />);

    await user.click(await screen.findByRole('button', { name: 'Notifications (2 unread)' }));
    await user.click(await screen.findByRole('button', { name: /Report Checked/i }));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/reports');
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications (1 unread)' })).toBeInTheDocument();
  });
});
