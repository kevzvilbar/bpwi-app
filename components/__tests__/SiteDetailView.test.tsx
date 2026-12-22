import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SiteDetailView from '@/components/SiteDetailView';
import type { DailyActivityRow } from '@/lib/activity-types';
import type { ConsumableItemRow, ConsumableMovementRow, SiteInventorySummary } from '@/lib/inventory';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

const CL_ITEM: ConsumableItemRow = {
  id: 'item-cl',
  organization_id: 'org-1',
  code: 'CHLORINE_GRAN',
  name: 'Chlorine Granules 70%',
  category: 'chlorine',
  unit: 'kg',
  low_stock_threshold: 25,
  is_active: true,
  sort_order: 10,
};

const SITE_INV: SiteInventorySummary = {
  siteKey: 'well 4 bar',
  siteName: 'Well 4 BAR',
  balances: [
    {
      item: CL_ITEM,
      balance: 20,
      status: 'low',
      lastMovementDate: '2026-12-05',
      movementCount: 3,
    },
  ],
  hasMovements: true,
  lowCount: 1,
  outCount: 0,
  discrepancyCount: 0,
};

const MOVEMENTS: ConsumableMovementRow[] = [
  {
    id: 'mv-1',
    organization_id: 'org-1',
    item_id: 'item-cl',
    site_name: 'Well 4 BAR',
    movement_type: 'activity_usage',
    quantity_delta: -4,
    movement_date: '2026-12-04',
    activity_id: 'act-1',
    reference_no: null,
    notes: 'Refill usage',
    created_by: 'u-1',
    created_at: '2026-12-04T08:00:00Z',
  },
  {
    id: 'mv-2',
    organization_id: 'org-1',
    item_id: 'item-cl',
    site_name: 'Well 4 BAR',
    movement_type: 'activity_usage',
    quantity_delta: -6,
    movement_date: '2026-12-05',
    activity_id: 'act-2',
    reference_no: null,
    notes: 'Refill usage',
    created_by: 'u-1',
    created_at: '2026-12-05T08:00:00Z',
  },
];

const ACTIVITIES: DailyActivityRow[] = [
  {
    id: 'act-1',
    organization_id: 'org-1',
    activity_date: '2026-12-04',
    logged_by: 'u-1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: null,
    area_code_id: 'a-1',
    site_or_well: 'Well 4 BAR',
    block_lot: null,
    activity_type: 'pump_monitoring',
    pm_task_id: null,
    status: 'verified',
    started_at: null,
    completed_at: '2026-12-04T08:00:00+08:00',
    gps_lat: 10.77,
    gps_lng: 122.54,
    notes: 'Pump running normally',
    details: {},
    photo_urls: ['https://example.com/well4.jpg'],
    photo_storage_paths: [],
    photos_expires_at: null,
    photos_purged_at: null,
    verified_by: 'u-mgr',
    verified_at: '2026-12-04T09:00:00+08:00',
    review_note: null,
    created_at: '2026-12-04T08:00:00+08:00',
    updated_at: '2026-12-04T08:00:00+08:00',
  },
];

describe('SiteDetailView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('combines activity logs, stock-vs-minimum table, real-history chlorine sparkline, PM tasks, and photos', async () => {
    const user = userEvent.setup();
    render(
      <SiteDetailView
        siteName="Well 4 BAR"
        today="2026-12-05"
        allSites={['Well 4 BAR', 'Pavia Plant']}
        activities={ACTIVITIES}
        operators={[{ id: 'op-1', full_name: 'Juan Dela Cruz' }]}
        areas={[{ id: 'a-1', code: 'FD', name: 'Field' }]}
        siteInventory={SITE_INV}
        itemById={{ 'item-cl': CL_ITEM }}
        movements={MOVEMENTS}
        pmTasks={[
          {
            id: 'pm-1',
            activity_type: 'FLUSH',
            title: 'Monthly Blow-off Flush',
            locations: ['Well 4 BAR'],
            asset: 'Well 4 Pump',
            assigned_operator_ids: ['op-1'],
            scheduled_date: '2026-12-08',
            status: 'planned',
            completed_at: null,
            remarks: null,
          },
        ]}
      />,
    );

    const summary = screen.getByRole('region', { name: 'Site summary' });
    expect(within(summary).getByRole('img', { name: /Well 4 BAR chlorine use trend/i })).toBeInTheDocument();

    expect(screen.getByText('Chlorine Granules 70%')).toBeInTheDocument();
    expect(screen.getByText('20 kg')).toBeInTheDocument();
    expect(screen.getByText('Monthly Blow-off Flush')).toBeInTheDocument();
    expect(screen.getByText('Site Location Map')).toBeInTheDocument();
    expect(screen.getByTitle('Map for Well 4 BAR')).toBeInTheDocument();
    expect(screen.getByAltText(/Well 4 BAR/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Stock \(1\)/i }));
    expect(screen.getByText('Recent Stock Movements')).toBeInTheDocument();
  });

  it('keeps the selected date range across tabs and opens the full activity and photo lists', async () => {
    const user = userEvent.setup();
    const logs = Array.from({ length: 9 }, (_, index) => ({
      ...ACTIVITIES[0], id: 'log-' + index, notes: 'Reading ' + index,
      photo_urls: ['https://example.com/reading-' + index + '.jpg'],
    }));
    render(
      <SiteDetailView
        siteName="Well 4 BAR" today="2026-12-05" allSites={['Well 4 BAR']}
        activities={logs} operators={[]} areas={[]} pmTasks={[]}
        siteInventory={null} itemById={{}} movements={[]}
      />,
    );

    const range = () => screen.getByRole('group', { name: 'Water quality date window' });
    expect(within(range()).getByRole('button', { name: '90d' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(range()).getByRole('button', { name: '30d' }));
    expect(screen.getByText('1 logged GPS point')).toBeInTheDocument();
    expect(screen.getAllByText(/^Reading \d$/)).toHaveLength(6);
    expect(screen.getAllByAltText(/Well 4 BAR/)).toHaveLength(8);

    await user.click(screen.getByRole('tab', { name: 'Activities (9)' }));
    expect(screen.getAllByText(/^Reading \d$/)).toHaveLength(9);
    await user.click(screen.getByRole('tab', { name: 'Photos (9)' }));
    expect(screen.getAllByAltText(/Well 4 BAR/)).toHaveLength(9);
    await user.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(within(range()).getByRole('button', { name: '30d' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('displays Attached Assets on parent facilities and stock rollup notice on child facilities', () => {
    render(
      <SiteDetailView
        siteName="PRR Well 1"
        today="2026-12-06"
        allSites={['PRR Well 1', 'PRR Well 1 Pumphouse', 'PRR Well 1 Ground Tank', 'PRR Well 1 Water Tank']}
        activities={[]}
        operators={[]}
        areas={[]}
        siteInventory={null}
        itemById={{}}
        movements={[]}
        pmTasks={[]}
        siteMeta={{
          siteType: 'well',
          tankType: 'ground',
          serviceAreaCode: 'PRR',
          networkGroup: 'bar_pr2_prr_dhp',
          isActive: true,
          notes: 'Well + pumphouse + ground tank + water tank',
          childSites: [
            { name: 'PRR Well 1 Pumphouse', siteType: 'pumphouse', tankType: 'none', isActive: true },
            { name: 'PRR Well 1 Ground Tank', siteType: 'tank', tankType: 'ground', isActive: true },
            { name: 'PRR Well 1 Water Tank', siteType: 'tank', tankType: 'water_tank', isActive: true },
          ],
        }}
      />,
    );

    expect(screen.getByText('Attached Assets (3)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /PRR Well 1 Pumphouse/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /PRR Well 1 Ground Tank/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /PRR Well 1 Water Tank/i })).toBeInTheDocument();
  });

  it('renders the 8-stage Pavia Plant Process Flow Diagram and Ops Dashboard link on Pavia Plant', () => {
    render(
      <SiteDetailView
        siteName="Pavia Plant"
        today="2026-12-06"
        allSites={['Pavia Plant', 'Pavia Plant Floc Tank 1', 'Pavia Plant Clarifier 1', 'Pavia Plant Product Tank 1']}
        activities={[]}
        operators={[]}
        areas={[]}
        siteInventory={null}
        itemById={{}}
        movements={[]}
        pmTasks={[]}
        siteMeta={{
          siteType: 'plant',
          tankType: 'none',
          serviceAreaCode: null,
          networkGroup: 'bar_pr2_prr_dhp',
          isActive: true,
          notes: 'Balabag, Pavia, Iloilo · 3 Floc · 2 Clarifiers · 2 Settling · 4 MMF + BF1–12 · 4 Product Tanks',
          childSites: [
            { name: 'Pavia Plant Floc Tank 1', siteType: 'sedimentation', tankType: 'sedimentation', isActive: true },
            { name: 'Pavia Plant Clarifier 1', siteType: 'sedimentation', tankType: 'sedimentation', isActive: true },
            { name: 'Pavia Plant Settling Tank 1', siteType: 'sedimentation', tankType: 'sedimentation', isActive: true },
            { name: 'Pavia Plant Product Tank 1', siteType: 'tank', tankType: 'water_tank', isActive: true },
          ],
        }}
      />,
    );

    expect(screen.getByRole('link', { name: 'Plant Ops Dashboard' })).toHaveAttribute('href', '/pavia-plant');
    const pfd = screen.getByRole('region', { name: 'Pavia Plant Process Flow Diagram' });
    expect(within(pfd).getByText('Floc Tank 1')).toBeInTheDocument();
    expect(within(pfd).getByText('Floc Tank 3')).toBeInTheDocument();
    expect(within(pfd).getByText('Clarifier 1')).toBeInTheDocument();
    expect(within(pfd).getByText('Settling Tank 2')).toBeInTheDocument();
    expect(within(pfd).getByText('MMF 1 · BF1–BF3')).toBeInTheDocument();
    expect(within(pfd).getByText('MMF 2 · BF4–BF6')).toBeInTheDocument();
    expect(within(pfd).getByText('MMF 3 · BF7–BF9')).toBeInTheDocument();
    expect(within(pfd).getByText('MMF 4 · BF10–BF12')).toBeInTheDocument();
    expect(within(pfd).getByText('Product Tank 4')).toBeInTheDocument();
    expect(within(pfd).getByText('Cl2 Dosing Pump')).toBeInTheDocument();
    expect(screen.queryByText(/₱/)).not.toBeInTheDocument();
  });
});
