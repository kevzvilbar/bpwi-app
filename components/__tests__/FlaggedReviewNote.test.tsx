import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MobileActivitiesAndSchedule from '../MobileActivitiesAndSchedule';
import type { DailyActivityRow } from '@/lib/activity-types';

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: () => ({
      delete: () => ({
        eq: () => ({
          select: () => Promise.resolve({ data: [], error: null }),
        }),
      }),
    }),
  }),
}));

const FLAGGED_LOG: DailyActivityRow = {
  id: 'act-mobile-flagged',
  organization_id: 'org-1',
  activity_date: '2026-04-10',
  logged_by: 'user-op',
  lead_operator_id: 'op-1',
  crew_operator_ids: [],
  shift_type_id: null,
  area_code_id: 'area-1',
  site_or_well: 'Pavia Plant',
  block_lot: null,
  activity_type: 'chlorine_refill',
  pm_task_id: null,
  job_order_id: null,
  status: 'flagged',
  started_at: '2026-04-10T01:00:00Z',
  completed_at: '2026-04-10T01:30:00Z',
  gps_lat: 10.77,
  gps_lng: 122.54,
  notes: 'Refilled dosing drum',
  details: {},
  photo_urls: [],
  photo_storage_paths: [],
  photos_expires_at: null,
  photos_purged_at: null,
  photo_hold: false,
  verified_by: 'head-1',
  verified_at: '2026-04-10T02:15:00Z',
  review_note: 'Please indicate whether Raw Water or Product Water drum was refilled.',
  is_sample: false,
  sample_expires_at: null,
  created_at: '2026-04-10T01:30:00Z',
  updated_at: '2026-04-10T02:15:00Z',
};

describe('MobileActivitiesAndSchedule flagged comment visibility', () => {
  it('shows the Head flag comment and Fix & Resubmit action to the sender on mobile logs', async () => {
    const user = userEvent.setup();
    const onEditActivity = vi.fn();

    render(
      <MobileActivitiesAndSchedule
        tab="activities"
        date="2026-04-10"
        today="2026-04-10"
        role="operator"
        userId="user-op"
        canLogActivity
        scopedActivities={[FLAGGED_LOG]}
        scheduleList={[]}
        opBy={new Map([['op-1', { id: 'op-1', full_name: 'Juan Dela Cruz', position: 'Operator', phone_number: null, default_station: 'PP' }]])}
        areaBy={new Map([['area-1', { id: 'area-1', code: 'PP', name: 'Pavia Plant', category: 'station' }]])}
        profiles={[{ id: 'head-1', full_name: 'Engr. Santos', job_title: 'Department Head', role: 'manager' }]}
        onEditActivity={onEditActivity}
        onActivityDeleted={vi.fn()}
        onNavigateDate={vi.fn()}
        onError={vi.fn()}
      />,
    );

    expect(screen.getByText(/Flagged by Engr\. Santos/)).toBeInTheDocument();
    expect(screen.getByText(/Supervisor Note:/)).toBeInTheDocument();
    expect(
      screen.getByText(/Please indicate whether Raw Water or Product Water drum was refilled\./),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Fix & Resubmit' }));
    expect(onEditActivity).toHaveBeenCalledWith(FLAGGED_LOG);
  });
});
