import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ActivitiesMonitor from '@/components/ActivitiesMonitor';
import { useDetailReviewQueue } from '@/components/activities/useDetailReviewQueue';
import type { DailyActivityRow } from '@/lib/activity-types';

const routerPushMock = vi.fn();
const updateVerificationRowMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: routerPushMock,
    replace: routerPushMock,
    refresh: vi.fn(),
  }),
}));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({}),
}));

vi.mock('@/lib/supabase/realtime', () => ({
  subscribeVisibilityAwareChannel: () => () => undefined,
}));

vi.mock('@/lib/activity-verification-api', () => ({
  updateActivityVerification: (...args: unknown[]) => updateVerificationRowMock(...args),
  updateActivitiesVerification: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

vi.mock('@/components/MiniLocationMap', () => ({
  default: () => <div className="maplibregl-map" data-testid="mini-location-map" />,
}));

vi.mock('@/lib/offline-queue', () => ({
  enqueueOfflineActivity: vi.fn(),
}));

const DATE = '2026-12-14';

function makeAct(id: string, overrides: Partial<DailyActivityRow> = {}): DailyActivityRow {
  return {
    id,
    organization_id: 'org-1',
    activity_date: DATE,
    logged_by: 'user-op1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: 'shift-day',
    area_code_id: 'area-pl',
    activity_type: 'pump_monitoring',
    site_or_well: 'Pavia Plant',
    block_lot: null,
    pm_task_id: null,
    job_order_id: null,
    started_at: '2026-12-14T00:00:00.000Z',
    completed_at: '2026-12-14T01:00:00.000Z',
    gps_lat: null,
    gps_lng: null,
    notes: `Log notes for ${id}`,
    details: {},
    status: 'submitted',
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    is_sample: false,
    photo_hold: false,
    created_at: '2026-12-14T01:00:00.000Z',
    updated_at: '2026-12-14T01:00:00.000Z',
    ...overrides,
  };
}

function touchPoint(x: number, y: number, target?: EventTarget) {
  return { touches: [{ clientX: x, clientY: y, target }] };
}

function renderMonitor(activities: DailyActivityRow[]) {
  return render(
    <ActivitiesMonitor
      date={DATE}
      today={DATE}
      orgId="org-1"
      orgName="BPWI"
      userId="user-mgr"
      role="manager"
      canDispatchJobOrders
      operatorId={null}
      userSignatureData={null}
      canLogActivity
      canLogSampleActivity={false}
      canVerifyActivity
      isAdmin={false}
      operators={[
        { id: 'op-1', full_name: 'Jose Marie Alipala Jr', position: 'Operator', phone_number: null, default_station: 'PL' },
        { id: 'op-2', full_name: 'Rheynante Toledo', position: 'Operator', phone_number: null, default_station: 'PL' },
      ]}
      shifts={[
        {
          id: 'shift-day',
          code: '7-4',
          description: 'Day Shift',
          duration_hours: 8,
          start_time: '07:00',
          end_time: '16:00',
          background_color: '#e0f2fe',
          text_color: '#0c4a6e',
          is_off: false,
        },
      ]}
      areas={[
        {
          id: 'area-pl',
          code: 'PL',
          name: 'Plant Operations',
          category: 'station',
          background_color: '#e0f2fe',
          text_color: '#0c4a6e',
        },
      ]}
      assignments={[]}
      standby={[]}
      pmTasks={[]}
      activities={activities}
      jobOrders={[]}
      handovers={[]}
      schemaWarning=""
    />,
  );
}

describe('Mobile Detail Review Queue & Swipe-to-Verify/Flag', () => {
  beforeEach(() => {
    routerPushMock.mockReset();
    updateVerificationRowMock.mockReset();
    updateVerificationRowMock.mockImplementation(
      async (_sb: unknown, id: string, patch: { status: 'verified' | 'flagged'; review_note?: string | null }) => ({
        data: makeAct(id, {
          status: patch.status,
          verified_by: 'user-mgr',
          verified_at: '2026-12-14T02:00:00.000Z',
          review_note: patch.review_note ?? null,
        }),
        error: null,
      }),
    );
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
  });

  afterEach(() => {
    cleanup();
  });

  it('Entry 1 (Review Selected): steps selected logs via swipe-right Verify then swipe-left Flag + quick chip', async () => {
    const user = userEvent.setup();
    renderMonitor([
      makeAct('act-1', { site_or_well: 'Well 1 PRR', completed_at: '2026-12-14T03:00:00.000Z' }),
      makeAct('act-2', { site_or_well: 'Pavia Plant', completed_at: '2026-12-14T02:00:00.000Z' }),
      makeAct('act-3', { site_or_well: 'Well 6 PR2', completed_at: '2026-12-14T01:00:00.000Z' }),
    ]);

    const checkboxes = screen.getAllByRole('checkbox', { name: /Select .* at /i });
    await user.click(checkboxes[0]);
    await user.click(checkboxes[1]);

    const reviewBtn = screen.getByRole('button', { name: /Review Selected \(2\)/i });
    await user.click(reviewBtn);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Reviewing 1 of 2')).toBeInTheDocument();
    expect(within(dialog).getByText('Selected')).toBeInTheDocument();
    expect(within(dialog).getByText('Well 1 PRR')).toBeInTheDocument();

    const swipeWrap = dialog.querySelector('.detail-swipe-wrap')!;
    fireEvent.touchStart(swipeWrap, touchPoint(120, 200));
    fireEvent.touchMove(swipeWrap, touchPoint(230, 202));
    expect(within(dialog).getByText('✓ Release to Verify')).toBeInTheDocument();
    fireEvent.touchEnd(swipeWrap);

    await waitFor(() => expect(updateVerificationRowMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(dialog).getByText('Pavia Plant')).toBeInTheDocument());
    expect(within(dialog).getByText('Reviewing 1 of 1')).toBeInTheDocument();

    fireEvent.touchStart(swipeWrap, touchPoint(280, 200));
    fireEvent.touchMove(swipeWrap, touchPoint(160, 204));
    expect(within(dialog).getByText('⚑ Release to Flag')).toBeInTheDocument();
    fireEvent.touchEnd(swipeWrap);

    const quickChip = within(dialog).getByRole('button', { name: 'Missing photo' });
    await user.click(quickChip);
    await user.click(within(dialog).getByRole('button', { name: 'Confirm Flag' }));

    await waitFor(() => expect(updateVerificationRowMock).toHaveBeenCalledTimes(2));
    expect(updateVerificationRowMock.mock.calls[1]?.[2]).toMatchObject({
      status: 'flagged',
      review_note: 'Missing photo',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText(/Reviewed all 2 selected logs/i)).toBeInTheDocument();
  });

  it('Entry 2 (Unverified feed): opens queue from Details, supports Skip / Prev, and advances on Verify', async () => {
    const user = userEvent.setup();
    renderMonitor([
      makeAct('act-1', { site_or_well: 'Well 1 PRR', completed_at: '2026-12-14T03:00:00.000Z' }),
      makeAct('act-2', { site_or_well: 'Well 2 BAR', completed_at: '2026-12-14T02:00:00.000Z' }),
      makeAct('act-3', { site_or_well: 'Well 6 PR2', status: 'verified', completed_at: '2026-12-14T01:00:00.000Z' }),
    ]);

    const detailsButtons = screen.getAllByRole('button', { name: 'Details' });
    await user.click(detailsButtons[0]);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Reviewing 1 of 2')).toBeInTheDocument();
    expect(within(dialog).getByText('Unverified')).toBeInTheDocument();
    expect(within(dialog).getByText('Well 1 PRR')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Skip ›' }));
    expect(within(dialog).getByText('Reviewing 2 of 2')).toBeInTheDocument();
    expect(within(dialog).getByText('Well 2 BAR')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '‹ Prev' }));
    expect(within(dialog).getByText('Reviewing 1 of 2')).toBeInTheDocument();
    expect(within(dialog).getByText('Well 1 PRR')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(within(dialog).getByText('Well 2 BAR')).toBeInTheDocument());
    expect(within(dialog).getByText('Reviewing 1 of 1')).toBeInTheDocument();
  });

  it('guardrails ignore map panning, viewport edges, and self-logged right swipes', () => {
    const onSwipeVerify = vi.fn();
    const onSwipeFlag = vi.fn();
    const onSelectId = vi.fn();

    function GuardHarness(p: { canVerify: boolean }) {
      const q = useDetailReviewQueue({
        selectedId: 'act-1',
        onSelectId,
        canVerify: p.canVerify,
        canFlag: true,
        onSwipeVerify,
        onSwipeFlag,
      });
      return (
        <div ref={q.wrapRef} data-testid="swipe-surface" {...q.swipeHandlers}>
          <div className="maplibregl-map" data-testid="map-area">Map</div>
        </div>
      );
    }

    const { rerender } = render(<GuardHarness canVerify />);
    const surface = screen.getByTestId('swipe-surface');
    const mapArea = screen.getByTestId('map-area');

    // Touch starting inside the map must NOT trigger swipe
    fireEvent.touchStart(mapArea, touchPoint(100, 150, mapArea));
    fireEvent.touchMove(surface, touchPoint(240, 152));
    fireEvent.touchEnd(surface);
    expect(onSwipeVerify).not.toHaveBeenCalled();

    // Touch starting within 24px viewport edge must NOT trigger swipe
    fireEvent.touchStart(surface, touchPoint(10, 150));
    fireEvent.touchMove(surface, touchPoint(150, 152));
    fireEvent.touchEnd(surface);
    expect(onSwipeVerify).not.toHaveBeenCalled();

    // Self-logged row (canVerify=false) blocks swipe-right Verify while still allowing swipe-left Flag
    rerender(<GuardHarness canVerify={false} />);
    fireEvent.touchStart(surface, touchPoint(120, 150));
    fireEvent.touchMove(surface, touchPoint(240, 152));
    fireEvent.touchEnd(surface);
    expect(onSwipeVerify).not.toHaveBeenCalled();

    fireEvent.touchStart(surface, touchPoint(260, 150));
    fireEvent.touchMove(surface, touchPoint(140, 152));
    fireEvent.touchEnd(surface);
    expect(onSwipeFlag).toHaveBeenCalledTimes(1);
  });
});
