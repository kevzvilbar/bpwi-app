import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import SiteDetailView from '@/components/SiteDetailView';
import type { DailyActivityRow } from '@/lib/activity-types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

function pumpLog(id: string, site: string, hours: number, hz: number | null, type = 'pump_monitoring'): DailyActivityRow {
  return {
    id,
    organization_id: 'org-1',
    activity_date: '2026-12-05',
    logged_by: 'u-1',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: null,
    area_code_id: 'a-1',
    site_or_well: site,
    block_lot: null,
    activity_type: type,
    pm_task_id: null,
    status: 'verified',
    started_at: hoursAgo(hours),
    completed_at: null,
    gps_lat: null,
    gps_lng: null,
    notes: null,
    details: hz === null ? {} : { vfdSetFreqHz: hz },
    photo_urls: [],
    photo_storage_paths: [],
    verified_by: null,
    verified_at: null,
    review_note: null,
    created_at: hoursAgo(hours),
    updated_at: hoursAgo(hours),
  } as unknown as DailyActivityRow;
}

function renderSite(siteName: string, activities: DailyActivityRow[], initialTab?: string) {
  return render(
    <SiteDetailView
      siteName={siteName}
      today="2026-12-05"
      allSites={[siteName]}
      activities={activities}
      operators={[{ id: 'op-1', full_name: 'Juan Dela Cruz' }]}
      areas={[{ id: 'a-1', code: 'FD', name: 'Field' }]}
      siteInventory={{ siteKey: siteName.toLowerCase(), siteName, balances: [], totals: { ok: 0, low: 0, out: 0, discrepancy: 0 } } as never}
      itemById={{}}
      movements={[]}
      pmTasks={[]}
      initialTab={initialTab}
    />,
  );
}

describe('Site detail: Pump frequency tab', () => {
  it('shows the tab for a VFD site and charts that site\'s frequencies only', async () => {
    const user = userEvent.setup();
    renderSite('BAR Well 3', [
      pumpLog('p1', 'BAR Well 3', 30, 48),
      pumpLog('p2', 'BAR Well 3', 3, 44.5),
      pumpLog('other', 'BAR Well 4', 2, 31),
      pumpLog('wrongType', 'BAR Well 3', 1, 59, 'tank_cleaning'),
    ]);
    await user.click(screen.getByRole('tab', { name: 'Pump frequency' }));
    expect(screen.getByRole('region', { name: 'Pump frequency' })).toBeInTheDocument();
    expect(screen.getByText('44.5 Hz')).toBeInTheDocument();
    expect(screen.queryByText('31 Hz')).not.toBeInTheDocument();
    expect(screen.queryByText('59 Hz')).not.toBeInTheDocument();
    expect(screen.getByText(/48 → 44\.5 Hz/)).toBeInTheDocument();
  });

  it('opens straight on the tab from a deep link', () => {
    renderSite('BAR Well 3', [pumpLog('p1', 'BAR Well 3', 3, 44.5)], 'pump-frequency');
    expect(screen.getByRole('region', { name: 'Pump frequency' })).toBeInTheDocument();
  });

  it('explains when the site has VFDs but no readings yet', () => {
    renderSite('BAR Well 3', [pumpLog('p1', 'BAR Well 3', 3, null)], 'pump-frequency');
    expect(screen.getByText('No pump frequency readings yet')).toBeInTheDocument();
  });

  it('has no tab, and ignores the deep link, for a site without VFDs', () => {
    renderSite('BAR Phase 1', [], 'pump-frequency');
    expect(screen.queryByRole('tab', { name: 'Pump frequency' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Pump frequency' })).not.toBeInTheDocument();
  });
});
