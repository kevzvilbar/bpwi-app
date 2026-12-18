import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import FieldOfflineShell from '@/components/FieldOfflineShell';
import type { FieldReferenceSnapshot } from '@/lib/offline-queue';
import type { DailyActivityRow } from '@/lib/activity-types';
import { addIsoDays, manilaToday } from '@/lib/date';

const loadSnapshotMock = vi.fn<() => Promise<FieldReferenceSnapshot | null>>();
const saveSnapshotMock = vi.fn<() => Promise<boolean>>();

const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
const fetchSnapshot = vi.fn();
vi.mock('@/lib/field-snapshot-api', () => ({
  fetchAndPersistFieldSnapshot: () => fetchSnapshot(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => router,
}));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
    channel: () => {
      const ch = {
        on: () => ch,
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel: vi.fn(),
  }),
}));

vi.mock('@/lib/offline-queue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/offline-queue')>();
  return {
    ...actual,
    loadFieldReferenceSnapshot: () => loadSnapshotMock(),
    saveFieldReferenceSnapshot: () => saveSnapshotMock(),
  };
});

describe('FieldOfflineShell', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
  });

  it('keeps the workspace loading until the first online refresh finishes without a cache', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    loadSnapshotMock.mockResolvedValue(null);
    let finish!: () => void;
    fetchSnapshot.mockReturnValueOnce(new Promise(resolve => {
      finish = () => resolve({ status: 'error', message: 'Field data unavailable' });
    }));
    render(<FieldOfflineShell />);
    await waitFor(() => expect(fetchSnapshot).toHaveBeenCalledOnce());
    expect(screen.getByRole('status', { name: 'Loading field workspace' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry Sync' })).toBeNull();
    finish();
    expect(await screen.findByText('Field data unavailable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry Sync' })).toBeInTheDocument();
  });

  it('shows empty-state guidance when offline without any cached snapshot', async () => {
    loadSnapshotMock.mockResolvedValue(null);
    render(<FieldOfflineShell />);
    await waitFor(() => {
      expect(screen.getByText('No offline field snapshot saved yet')).toBeInTheDocument();
    });
  });

  it('renders cached reference data when offline with snapshot metadata and no SSR dependency', async () => {
    loadSnapshotMock.mockResolvedValue({
      userId: 'u-op-1',
      orgId: 'org-1',
      role: 'operator',
      operatorId: 'op-1',
      canClosePm: true,
      canLogActivity: true,
      canLogSampleActivity: false,
      canVerifyActivity: false,
      savedAt: '2026-11-26T08:00:00.000Z',
      snapshotDate: '2026-11-26',
      operators: [
        { id: 'op-1', full_name: 'Juan Dela Cruz', position: 'Operator', phone_number: null, default_station: 'PL' },
      ],
      shifts: [],
      areas: [{ id: 'a-1', code: 'PL', name: 'Plant', category: 'station' }],
      assignments: [],
      yesterdayAssignments: [],
      standby: [],
      tasks: [
        {
          id: 'pm-1',
          activity_type: 'FLUSH',
          title: 'Flush Line 1',
          locations: ['Well 4 BAR'],
          asset: 'Well 4',
          assigned_operator_ids: ['op-1'],
          completed_by_operator_ids: [],
          scheduled_date: '2026-11-27',
          status: 'planned',
          completed_at: null,
          remarks: null,
        },
      ],
      activityTypes: [{ code: 'FLUSH', label: 'Line Flushing', short_label: 'Flush', color: '#0284c7' }],
      recentActivities: [],
    });

    render(<FieldOfflineShell />);

    await waitFor(() => {
      expect(screen.getByText('Offline Snapshot')).toBeInTheDocument();
    });
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument();
    expect(screen.getAllByText('Well 4 BAR').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Juan Dela Cruz/).length).toBeGreaterThan(0);
  });
  it('shows flagged logs saved in the snapshot and drops ones that left the 14-day window', async () => {
    const today = manilaToday();
    const flagged = (id: string, activity_date: string) =>
      ({
        id,
        organization_id: 'org-1',
        activity_date,
        logged_by: 'u-op-1',
        lead_operator_id: 'op-1',
        crew_operator_ids: [],
        activity_type: 'pump_monitoring',
        site_or_well: `Site ${id}`,
        status: 'flagged',
        review_note: 'Please correct',
        details: {},
        photo_urls: [],
        created_at: `${activity_date}T01:00:00Z`,
        updated_at: `${activity_date}T01:00:00Z`,
      }) as unknown as DailyActivityRow;
    loadSnapshotMock.mockResolvedValue({
      userId: 'u-op-1',
      orgId: 'org-1',
      role: 'operator',
      operatorId: 'op-1',
      canClosePm: true,
      canLogActivity: true,
      canLogSampleActivity: false,
      canVerifyActivity: false,
      savedAt: new Date().toISOString(),
      snapshotDate: today,
      operators: [{ id: 'op-1', full_name: 'Juan Dela Cruz', position: 'Operator', phone_number: null, default_station: 'PL' }],
      shifts: [],
      areas: [],
      assignments: [],
      yesterdayAssignments: [],
      standby: [],
      tasks: [],
      activityTypes: [],
      recentActivities: [],
      reviewQueue: [flagged('stale', addIsoDays(today, -20)), flagged('recent', addIsoDays(today, -3))],
    });

    render(<FieldOfflineShell />);

    await waitFor(() => {
      expect(screen.getByText(/Flagged log/)).toBeInTheDocument();
    });
    expect(screen.getByText(/Site recent/)).toBeInTheDocument();
    expect(screen.queryByText(/Site stale/)).not.toBeInTheDocument();
    expect(screen.queryByText(/flagged logs need correction/)).not.toBeInTheDocument();
  });
});
