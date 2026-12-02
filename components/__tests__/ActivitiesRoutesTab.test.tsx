import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ActivitiesRoutesTab from '@/components/ActivitiesRoutesTab';
import type { DailyActivityRow } from '@/lib/activity-types';
import type { RouteBaseRow } from '@/lib/route-bases';

type DbResult<T = unknown> = Promise<{ data: T; error: { message: string } | null }>;

const routeBaseInsertPayloads: Array<Record<string, unknown>> = [];
const routeBaseInsertSingleMock = vi.fn<() => DbResult<RouteBaseRow>>();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table === 'route_bases') {
        return {
          insert: (payload: Record<string, unknown>) => {
            routeBaseInsertPayloads.push(payload);
            return {
              select: () => ({
                single: routeBaseInsertSingleMock,
              }),
            };
          },
          update: () => ({
            eq: () => Promise.resolve({ error: null }),
          }),
          delete: () => ({
            eq: () => Promise.resolve({ error: null }),
          }),
        };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

vi.mock('@/components/FreeRouteMap', () => ({
  default: ({ stops }: { stops: Array<{ id: string; label: string }> }) => (
    <div data-testid="mock-free-route-map">
      {stops.map((s) => `${s.id}:${s.label}`).join(' | ')}
    </div>
  ),
}));

const OPERATORS = [
  { id: 'op-a', full_name: 'Alice Santos', position: 'Plant Operator' },
  { id: 'op-b', full_name: 'Bob Reyes', position: 'Field Technician' },
  { id: 'op-c', full_name: 'Charlie Cruz', position: 'Relief Operator' },
];

const AREAS = [{ id: 'area-pl', code: 'PL', name: 'Plant Operations' }];

const ROUTE_BASES: RouteBaseRow[] = [
  {
    id: 'base-pavia',
    name: 'Pavia Plant',
    lat: 10.7751,
    lng: 122.5432,
    is_default: true,
    operator_ids: ['op-a'],
    sort_order: 0,
  },
  {
    id: 'base-wake',
    name: 'Wakeboard Plant',
    lat: 10.761,
    lng: 122.518,
    is_default: false,
    operator_ids: ['op-b'],
    sort_order: 1,
  },
];

function makeAct(id: string, opId: string, lat: number, lng: number, site: string): DailyActivityRow {
  return {
    id,
    organization_id: 'org-1',
    activity_date: '2026-12-02',
    logged_by: 'user-1',
    lead_operator_id: opId,
    crew_operator_ids: [],
    shift_type_id: null,
    area_code_id: 'area-pl',
    site_or_well: site,
    block_lot: null,
    activity_type: 'pump_monitoring',
    pm_task_id: null,
    job_order_id: null,
    status: 'submitted',
    started_at: '2026-12-02T01:00:00Z',
    completed_at: '2026-12-02T02:00:00Z',
    gps_lat: lat,
    gps_lng: lng,
    notes: null,
    details: {},
    photo_urls: [],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    signature_data: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    created_at: '2026-12-02T02:00:00Z',
    updated_at: '2026-12-02T02:00:00Z',
  };
}

const ACTIVITIES: DailyActivityRow[] = [
  makeAct('act-a', 'op-a', 10.781, 122.549, 'Site A'),
  makeAct('act-b', 'op-b', 10.758, 122.515, 'Site B'),
  makeAct('act-c', 'op-c', 10.77, 122.53, 'Site C'),
];

describe('ActivitiesRoutesTab multi-base routing', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    routeBaseInsertPayloads.length = 0;
    localStorage.clear();
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          source: 'osrm',
          totalDistanceMeters: 2500,
          totalDurationSeconds: 300,
          legs: [
            { distanceMeters: 1250, durationSeconds: 150 },
            { distanceMeters: 1250, durationSeconds: 150 },
          ],
          encodedPolylines: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('automatically selects each employee group starting base and falls back to default for unassigned staff', async () => {
    const user = userEvent.setup();

    render(
      <ActivitiesRoutesTab
        date="2026-12-02"
        canVerifyActivity
        isAdmin
        orgId="org-1"
        canManageRouteBases
        routeBases={ROUTE_BASES}
        routeBasesTableReady
        operatorId="op-a"
        operators={OPERATORS}
        areas={AREAS}
        activities={ACTIVITIES}
      />,
    );

    expect(screen.getByTestId('mock-free-route-map').textContent).toContain('base-hq-start:Pavia Plant');
    expect(screen.getByRole('option', { name: 'Auto: Pavia Plant' })).toBeInTheDocument();

    // Switch to Bob Reyes (assigned to Wakeboard Plant)
    await user.selectOptions(screen.getByLabelText(/Operator \/ Field Staff/i), 'op-b');
    await waitFor(() => {
      expect(screen.getByTestId('mock-free-route-map').textContent).toContain('base-hq-start:Wakeboard Plant');
    });
    expect(screen.getByRole('option', { name: 'Auto: Wakeboard Plant' })).toBeInTheDocument();

    // Switch to Charlie Cruz (unassigned -> uses default Pavia Plant)
    await user.selectOptions(screen.getByLabelText(/Operator \/ Field Staff/i), 'op-c');
    await waitFor(() => {
      expect(screen.getByTestId('mock-free-route-map').textContent).toContain('base-hq-start:Pavia Plant');
    });
  });

  it('lets authorized managers add a new shared starting base and assign employees', async () => {
    const user = userEvent.setup();
    const onRouteBasesChange = vi.fn();
    routeBaseInsertSingleMock.mockResolvedValue({
      data: {
        id: 'base-main',
        name: 'Main Office',
        lat: 10.74,
        lng: 122.55,
        is_default: false,
        operator_ids: ['op-c'],
        sort_order: 2,
      },
      error: null,
    });

    render(
      <ActivitiesRoutesTab
        date="2026-12-02"
        canVerifyActivity
        isAdmin
        orgId="org-1"
        canManageRouteBases
        routeBases={ROUTE_BASES}
        routeBasesTableReady
        onRouteBasesChange={onRouteBasesChange}
        operatorId="op-a"
        operators={OPERATORS}
        areas={AREAS}
        activities={ACTIVITIES}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Manage Starting Bases' }));
    await user.click(screen.getByRole('button', { name: '+ Add Starting Base' }));

    await user.type(screen.getByLabelText('Base Name'), 'Main Office');
    await user.type(screen.getByLabelText('Base Latitude'), '10.740000');
    await user.type(screen.getByLabelText('Base Longitude'), '122.550000');
    await user.click(screen.getByRole('button', { name: /\+ Charlie Cruz/i }));

    await user.click(screen.getByRole('button', { name: 'Save Base' }));

    await waitFor(() => expect(routeBaseInsertSingleMock).toHaveBeenCalledTimes(1));
    expect(routeBaseInsertPayloads[0]).toMatchObject({
      organization_id: 'org-1',
      name: 'Main Office',
      lat: 10.74,
      lng: 122.55,
      is_default: false,
      operator_ids: ['op-c'],
    });
    expect(onRouteBasesChange).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: 'base-main', name: 'Main Office' })]),
    );
    expect(await screen.findByRole('option', { name: 'Main Office' })).toBeInTheDocument();
  });
});
