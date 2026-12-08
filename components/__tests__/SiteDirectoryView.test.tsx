import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import SiteDirectoryView from '@/components/SiteDirectoryView';
import { summarizeSiteDirectory } from '@/lib/site-detail';

describe('SiteDirectoryView', () => {
  it('groups Treatment Plants, Network A & B, separates Facilities vs Zones, and searches child assets', async () => {
    const user = userEvent.setup();
    const entries = summarizeSiteDirectory({
      today: '2026-12-06',
      catalogSites: [
        { id: 'p1', name: 'Pavia Plant', site_type: 'plant', network_group: 'bar_pr2_prr_dhp', notes: 'Balabag, Pavia, Iloilo', sort_order: 1 },
        { id: 'p2', name: 'Wakeboard Plant', site_type: 'plant', network_group: 'bar_pr2_prr_dhp', notes: 'Deca Wakeboard, at PRR', sort_order: 2 },
        { id: 'wb1', name: 'Wakeboard Well 1', parent_id: 'p2', site_type: 'well', network_group: 'bar_pr2_prr_dhp', sort_order: 3 },
        { id: 'bar1', name: 'BAR Well 1', area_code: 'BAR', site_type: 'well', tank_type: 'ewt', network_group: 'bar_pr2_prr_dhp', sort_order: 10 },
        { id: 'bar1ph', name: 'BAR Well 1 Pumphouse', parent_id: 'bar1', area_code: 'BAR', site_type: 'pumphouse', network_group: 'bar_pr2_prr_dhp', sort_order: 11 },
        { id: 'prrw2', name: 'PRR Well 2', area_code: 'PRR', site_type: 'well', network_group: 'bar_pr2_prr_dhp', is_active: false, sort_order: 34 },
        { id: 'barp1', name: 'BAR Phase 1', area_code: 'BAR', site_type: 'zone', network_group: 'bar_pr2_prr_dhp', sort_order: 26 },
        { id: 'legt1', name: 'LEG Tank 1', area_code: 'LEG', site_type: 'tank', tank_type: 'ewt', network_group: 'leganes', sort_order: 71 },
      ],
      activities: [],
      siteInventories: [],
      pmTasks: [],
    });

    render(<SiteDirectoryView entries={entries} today="2026-12-06" />);

    const plantsRegion = screen.getByRole('region', { name: 'Treatment Plants' });
    expect(within(plantsRegion).getByText('Pavia Plant')).toBeInTheDocument();
    expect(within(plantsRegion).getByText('Wakeboard Plant')).toBeInTheDocument();

    const netA = screen.getByRole('region', { name: /Network A/i });
    expect(within(netA).getByText('BAR Well 1')).toBeInTheDocument();
    expect(within(netA).getByText('PRR Well 2')).toBeInTheDocument();
    expect(within(netA).getByText('Inactive')).toBeInTheDocument();
    expect(within(netA).getByText('BAR Phase 1')).toBeInTheDocument();

    const netB = screen.getByRole('region', { name: /Network B/i });
    expect(within(netB).getByText('LEG Tank 1')).toBeInTheDocument();

    // Filter to Zones only -> hides Facilities & Plants
    await user.click(screen.getByRole('tab', { name: /Zones \(1\)/i }));
    expect(screen.queryByText('Pavia Plant')).not.toBeInTheDocument();
    expect(screen.getByText('BAR Phase 1')).toBeInTheDocument();

    // Back to All and toggle Inactive off
    await user.click(screen.getByRole('tab', { name: /All \(/i }));
    await user.click(screen.getByRole('button', { name: /Showing Inactive/i }));
    expect(screen.queryByText('PRR Well 2')).not.toBeInTheDocument();

    // Searching a child asset name ('Pumphouse') keeps its parent facility card visible
    await user.type(screen.getByPlaceholderText(/Search plant/i), 'Pumphouse');
    expect(screen.getByText('BAR Well 1')).toBeInTheDocument();
    expect(screen.queryByText('Pavia Plant')).not.toBeInTheDocument();
  });

  it('compacts Pavia Plant 11 process units into clean range pills while still matching individual units on search', async () => {
    const user = userEvent.setup();
    const entries = summarizeSiteDirectory({
      today: '2026-12-06',
      catalogSites: [
        { id: 'p1', name: 'Pavia Plant', site_type: 'plant', network_group: 'bar_pr2_prr_dhp', sort_order: 1 },
        { id: 'f1', name: 'Pavia Plant Floc Tank 1', parent_id: 'p1', site_type: 'sedimentation', tank_type: 'sedimentation', sort_order: 101 },
        { id: 'f2', name: 'Pavia Plant Floc Tank 2', parent_id: 'p1', site_type: 'sedimentation', tank_type: 'sedimentation', sort_order: 102 },
        { id: 'f3', name: 'Pavia Plant Floc Tank 3', parent_id: 'p1', site_type: 'sedimentation', tank_type: 'sedimentation', sort_order: 103 },
        { id: 'c1', name: 'Pavia Plant Clarifier 1', parent_id: 'p1', site_type: 'sedimentation', tank_type: 'sedimentation', sort_order: 104 },
        { id: 'c2', name: 'Pavia Plant Clarifier 2', parent_id: 'p1', site_type: 'sedimentation', tank_type: 'sedimentation', sort_order: 105 },
        { id: 's1', name: 'Pavia Plant Settling Tank 1', parent_id: 'p1', site_type: 'sedimentation', tank_type: 'sedimentation', sort_order: 106 },
        { id: 's2', name: 'Pavia Plant Settling Tank 2', parent_id: 'p1', site_type: 'sedimentation', tank_type: 'sedimentation', sort_order: 107 },
        { id: 'pt1', name: 'Pavia Plant Product Tank 1', parent_id: 'p1', site_type: 'tank', tank_type: 'water_tank', sort_order: 108 },
        { id: 'pt2', name: 'Pavia Plant Product Tank 2', parent_id: 'p1', site_type: 'tank', tank_type: 'water_tank', sort_order: 109 },
        { id: 'pt3', name: 'Pavia Plant Product Tank 3', parent_id: 'p1', site_type: 'tank', tank_type: 'water_tank', sort_order: 110 },
        { id: 'pt4', name: 'Pavia Plant Product Tank 4', parent_id: 'p1', site_type: 'tank', tank_type: 'water_tank', sort_order: 111 },
        { id: 'bar1', name: 'BAR Well 1', area_code: 'BAR', site_type: 'well', tank_type: 'ewt', network_group: 'bar_pr2_prr_dhp', sort_order: 10 },
      ],
      activities: [],
      siteInventories: [],
      pmTasks: [],
    });

    render(<SiteDirectoryView entries={entries} today="2026-12-06" />);

    const paviaCard = screen.getByRole('link', { name: /Pavia Plant/i });
    expect(within(paviaCard).getByText('Floc Tanks 1–3')).toBeInTheDocument();
    expect(within(paviaCard).getByText('Clarifiers 1–2')).toBeInTheDocument();
    expect(within(paviaCard).getByText('Settling Tanks 1–2')).toBeInTheDocument();
    expect(within(paviaCard).getByText('Product Tanks 1–4')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText(/Search plant/i), 'Clarifier 2');
    expect(screen.getByRole('link', { name: /Pavia Plant/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /BAR Well 1/i })).not.toBeInTheDocument();
  });

  it('hides the Facilities tab when it would be identical to All (no zones)', () => {
    const entries = summarizeSiteDirectory({
      today: '2026-12-06',
      catalogSites: [
        { id: 'bar1', name: 'BAR Well 1', area_code: 'BAR', site_type: 'well', network_group: 'bar_pr2_prr_dhp', sort_order: 10 },
        { id: 'legt1', name: 'LEG Tank 1', area_code: 'LEG', site_type: 'tank', network_group: 'leganes', sort_order: 71 },
      ],
      activities: [],
      siteInventories: [],
      pmTasks: [],
    });
    render(<SiteDirectoryView entries={entries} today="2026-12-06" />);
    expect(screen.getByRole('tab', { name: /All \(2\)/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Facilities/ })).not.toBeInTheDocument();
  });
});
