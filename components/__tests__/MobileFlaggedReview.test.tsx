import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import MobileView from '@/components/MobileView';
import type { DailyActivityRow } from '@/lib/activity-types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({ from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) }) }),
}));
vi.mock('@/lib/supabase/realtime', () => ({ subscribeVisibilityAwareChannel: vi.fn(() => vi.fn()) }));

function log(id: string, over: Partial<DailyActivityRow> = {}): DailyActivityRow {
  return {
    id,
    organization_id: 'org-1',
    activity_date: '2026-12-06',
    logged_by: 'u-1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: null,
    area_code_id: 'ar-1',
    site_or_well: `Site ${id}`,
    block_lot: null,
    activity_type: 'pump_monitoring',
    pm_task_id: null,
    status: 'submitted',
    started_at: null,
    completed_at: null,
    gps_lat: null,
    gps_lng: null,
    notes: null,
    details: {},
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    photo_hold: false,
    photo_hold_by: null,
    photo_hold_at: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    created_at: '2026-12-06T01:00:00Z',
    updated_at: '2026-12-06T01:00:00Z',
    ...over,
  } as DailyActivityRow;
}

function renderField(over: Partial<React.ComponentProps<typeof MobileView>> = {}) {
  return render(
    <MobileView
      date="2026-12-06"
      today="2026-12-06"
      nowMinutes={600}
      orgId="org-1"
      userId="u-1"
      role="operator"
      operatorId="op-1"
      canClosePm
      canLogActivity
      disableSnapshotSave
      paviaTodayReadingLogged={false}
      operators={[{ id: 'op-1', full_name: 'Exo John Rogador', position: 'Plant Operator', phone_number: null, default_station: null }]}
      shifts={[]}
      areas={[{ id: 'ar-1', code: 'PL', name: 'Pavia Plant', category: 'plant' }]}
      assignments={[]}
      yesterdayAssignments={[]}
      standby={[]}
      tasks={[]}
      activityTypes={[]}
      initialActivities={[]}
      error=""
      {...over}
    />,
  );
}

describe('mobile field view: flagged logs across the review window', () => {
  it('shows a flagged log from an earlier day with its date, even though today has no logs', () => {
    renderField({
      initialReviewQueue: [log('old', { activity_date: '2026-12-01', status: 'flagged', review_note: 'Photo is blurry' })],
    });
    expect(screen.getByText(/Flagged log/)).toBeInTheDocument();
    expect(screen.getByText(/\(Dec 1\)/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fix & Resubmit' })).toBeInTheDocument();
  });

  it('summarises several flagged logs with the oldest date and a single Fix oldest button', () => {
    renderField({
      initialReviewQueue: [
        log('a', { activity_date: '2026-12-01', status: 'flagged', review_note: 'Redo reading' }),
        log('b', { activity_date: '2026-12-04', status: 'flagged' }),
      ],
    });
    expect(screen.getByText(/2 flagged logs need correction/)).toBeInTheDocument();
    expect(screen.getByText(/Oldest is from Dec 1/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fix oldest (2)' })).toBeInTheDocument();
  });

  it('never shows other people\'s flagged logs or already-fixed ones to an operator', () => {
    renderField({
      initialReviewQueue: [
        log('theirs', { activity_date: '2026-12-02', status: 'flagged', logged_by: 'u-9' }),
        log('revised', { activity_date: '2026-12-03', status: 'submitted', review_note: 'was flagged' }),
      ],
    });
    expect(screen.queryByText(/Flagged log/)).not.toBeInTheDocument();
    expect(screen.queryByText(/flagged logs need correction/)).not.toBeInTheDocument();
  });

  it('clears the banner once a synced save turns the flagged log back into a submitted one', () => {
    renderField({
      initialReviewQueue: [log('old', { activity_date: '2026-12-01', status: 'flagged', review_note: 'Fix it' })],
    });
    expect(screen.getByText(/Flagged log/)).toBeInTheDocument();
    act(() => {
      window.dispatchEvent(
        new CustomEvent('bpwi-offline-activity-synced', {
          detail: { rows: [log('old', { activity_date: '2026-12-01', status: 'submitted', review_note: 'Fix it' })] },
        }),
      );
    });
    expect(screen.queryByText(/Flagged log/)).not.toBeInTheDocument();
  });

  it('lists a flagged log before newer logs in today\'s Logs tab and keeps other days out of it', async () => {
    const user = userEvent.setup();
    renderField({
      initialActivities: [
        log('normal', { created_at: '2026-12-06T05:00:00Z' }),
        log('flag', { status: 'flagged', review_note: 'x', created_at: '2026-12-06T01:00:00Z' }),
      ],
      initialReviewQueue: [log('elsewhere', { activity_date: '2026-12-01', status: 'flagged', site_or_well: 'Elsewhere Well' })],
    });
    await user.click(screen.getByRole('tab', { name: /Logs/ }));
    const flagged = screen.getAllByText(/Site flag/)[0];
    const normal = screen.getAllByText(/Site normal/)[0];
    expect(flagged.compareDocumentPosition(normal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/Elsewhere Well/)).not.toBeInTheDocument();
    expect(within(screen.getByRole('tab', { name: /Logs/ })).getByText(/Logs \(2\)/)).toBeInTheDocument();
  });
});
