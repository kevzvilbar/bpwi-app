import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SitesWorkspace from '@/components/SitesWorkspace';
import PmLocationsManagerModal from '@/components/PmLocationsManagerModal';
import PmGensetsModal from '@/components/PmGensetsModal';
import { summarizeSiteDirectory } from '@/lib/site-detail';
import type { PmLocationRow } from '@/lib/pm-locations';
import type { GensetRow } from '@/lib/gensets';

const routerRefreshMock = vi.fn();
const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: routerRefreshMock,
  }),
  useSearchParams: () => nav.params,
}));

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: () => ({
      insert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: async () => ({
            data: { id: 'loc-new', sort_order: 99, ...payload },
            error: null,
          }),
        }),
      }),
      update: () => ({
        eq: async () => ({ error: null }),
      }),
      delete: () => ({
        eq: async () => ({ error: null }),
      }),
    }),
    rpc: async () => ({ data: {}, error: null }),
  }),
}));

const SAMPLE_PM_LOCATIONS: PmLocationRow[] = [
  {
    id: 'p1',
    name: 'Pavia Plant',
    sort_order: 1,
    site_type: 'plant',
    network_group: 'bar_pr2_prr_dhp',
    is_active: true,
    max_active_gensets: 2,
  },
  {
    id: 'bar1',
    name: 'BAR Well 1',
    sort_order: 10,
    area_code: 'BAR',
    site_type: 'well',
    tank_type: 'ewt',
    network_group: 'bar_pr2_prr_dhp',
    is_active: true,
    max_active_gensets: 1,
  },
  {
    id: 'prr2',
    name: 'PRR Well 2',
    sort_order: 20,
    area_code: 'PRR',
    site_type: 'well',
    network_group: 'bar_pr2_prr_dhp',
    is_active: false,
    max_active_gensets: 1,
  },
];

const SAMPLE_GENSETS: GensetRow[] = [
  {
    id: 'gs-1',
    control_no: 'GS-01',
    brand_model: 'Cummins C110D5',
    kva_rating: '100 kVA',
    fuel_type: 'Diesel',
    status: 'active',
    current_location: 'BAR Well 1',
    notes: null,
  },
];

const SAMPLE_ENTRIES = summarizeSiteDirectory({
  today: '2026-12-09',
  catalogSites: SAMPLE_PM_LOCATIONS,
  activities: [],
  siteInventories: [],
  pmTasks: [],
});

describe('SitesWorkspace', () => {
  beforeEach(() => {
    nav.params = new URLSearchParams();
    routerRefreshMock.mockClear();
    window.history.replaceState(null, '', '/sites');
  });

  it('hides management tabs for roles without edit access even if a management tab query is passed', () => {
    render(
      <SitesWorkspace
        entries={SAMPLE_ENTRIES}
        today="2026-12-09"
        orgId="org-1"
        canManageAssets={false} canManageGensets={false}
        initialTab="locations"
        pmLocations={SAMPLE_PM_LOCATIONS}
        pmLocationsTableReady={true}
        areas={[]}
        gensets={[]}
        gensetsTableReady={true}
      />,
    );

    expect(screen.getByRole('heading', { name: /Sites & Wells Directory/i })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Sites workspace sections' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Sites & Locations/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Gensets & Assignments/i })).not.toBeInTheDocument();
  });

  it('switches between Directory, Sites & Locations, and Gensets tabs, syncs newly added sites to Gensets, and refreshes Directory', async () => {
    const user = userEvent.setup();

    render(
      <SitesWorkspace
        entries={SAMPLE_ENTRIES}
        today="2026-12-09"
        orgId="org-1"
        canManageAssets={true} canManageGensets={true}
        initialTab="directory"
        pmLocations={SAMPLE_PM_LOCATIONS}
        pmLocationsTableReady={true}
        areas={[]}
        gensets={SAMPLE_GENSETS}
        gensetsTableReady={true}
      />,
    );

    const workspaceTabs = screen.getByRole('tablist', { name: 'Sites workspace sections' });
    expect(within(workspaceTabs).getByRole('tab', { name: 'Directory (3)' })).toBeInTheDocument();
    expect(within(workspaceTabs).getByRole('tab', { name: 'Sites & Locations (3)' })).toBeInTheDocument();
    expect(within(workspaceTabs).getByRole('tab', { name: 'Gensets & Assignments (1)' })).toBeInTheDocument();

    // Switch to Sites & Locations tab
    await user.click(within(workspaceTabs).getByRole('tab', { name: 'Sites & Locations (3)' }));
    expect(window.location.search).toBe('?tab=locations');

    // Filter inactive sites
    await user.click(screen.getByRole('button', { name: 'Inactive (1)' }));
    expect(screen.getByDisplayValue('PRR Well 2')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('BAR Well 1')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'All (3)' }));

    // Add a new canonical site
    await user.type(screen.getByLabelText('New site or location name'), 'BAR Well 3');
    await user.click(screen.getByRole('button', { name: '+ Add Site' }));
    expect(await screen.findByText('Added "BAR Well 3".')).toBeInTheDocument();
    expect(within(workspaceTabs).getByRole('tab', { name: 'Sites & Locations (4)' })).toBeInTheDocument();

    // Switch to Gensets & Assignments tab -> newly added BAR Well 3 appears immediately in site dropdown
    await user.click(within(workspaceTabs).getByRole('tab', { name: 'Gensets & Assignments (1)' }));
    expect(window.location.search).toBe('?tab=gensets');
    const siteSelect = screen.getByLabelText('Assigned site') as HTMLSelectElement;
    expect(Array.from(siteSelect.options).some((o) => o.value === 'BAR Well 3')).toBe(true);

    // Return to Directory -> triggers router.refresh because sites were mutated
    await user.click(within(workspaceTabs).getByRole('tab', { name: 'Directory (3)' }));
    expect(window.location.search).toBe('');
    expect(routerRefreshMock).toHaveBeenCalledTimes(1);
  });

  it('respects deep-link initialTab for gensets and links back from PM contextual modals', () => {
    render(
      <SitesWorkspace
        entries={SAMPLE_ENTRIES}
        today="2026-12-09"
        orgId="org-1"
        canManageAssets={true} canManageGensets={true}
        initialTab="gensets"
        pmLocations={SAMPLE_PM_LOCATIONS}
        pmLocationsTableReady={true}
        areas={[]}
        gensets={SAMPLE_GENSETS}
        gensetsTableReady={true}
      />,
    );

    expect(screen.getByText('GS-01')).toBeInTheDocument();

    render(
      <>
        <PmLocationsManagerModal
          open={true}
          orgId="org-1"
          canEdit={true}
          tableReady={true}
          pmLocations={SAMPLE_PM_LOCATIONS}
          setPmLocations={vi.fn()}
          areas={[]}
          onClose={vi.fn()}
        />
        <PmGensetsModal
          open={true}
          orgId="org-1"
          canEdit={true}
          tableReady={true}
          gensets={SAMPLE_GENSETS}
          setGensets={vi.fn()}
          savedLocations={[]}
          onClose={vi.fn()}
        />
      </>,
    );

    expect(screen.getByRole('heading', { name: 'Manage Sites & Locations' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Manage Gensets & Site Assignments' })).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: /Open in Sites/i });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/sites?tab=locations', '/sites?tab=gensets']);
  });

  describe('following the URL tab while mounted', () => {
    const props = {
      entries: SAMPLE_ENTRIES,
      today: '2026-12-09',
      orgId: 'org-1',
      canManageAssets: true,
      canManageGensets: true,
      pmLocations: SAMPLE_PM_LOCATIONS,
      pmLocationsTableReady: true,
      areas: [],
      gensets: [],
      gensetsTableReady: true,
    };
    const selected = (name: RegExp) => screen.getByRole('tab', { name }).getAttribute('aria-selected');

    it('switches tab when ?tab= changes after mount (command palette link while already on /sites)', () => {
      const { rerender } = render(<SitesWorkspace {...props} initialTab={null} />);
      expect(selected(/Directory/)).toBe('true');

      nav.params = new URLSearchParams('tab=gensets');
      rerender(<SitesWorkspace {...props} initialTab="gensets" />);
      expect(selected(/Gensets/)).toBe('true');
      expect(selected(/Directory/)).toBe('false');

      nav.params = new URLSearchParams('tab=locations');
      rerender(<SitesWorkspace {...props} initialTab="locations" />);
      expect(selected(/Sites & Locations/)).toBe('true');
    });

    it('re-opens a tab the user already left: deep link, click away, deep link again', async () => {
      const user = userEvent.setup();
      nav.params = new URLSearchParams('tab=gensets');
      const { rerender } = render(<SitesWorkspace {...props} initialTab="gensets" />);
      expect(selected(/Gensets/)).toBe('true');

      // The user clicks Directory; the app rewrites the URL to /sites (no ?tab=)
      await user.click(screen.getByRole('tab', { name: /Directory/ }));
      nav.params = new URLSearchParams();
      rerender(<SitesWorkspace {...props} initialTab="gensets" />);
      expect(selected(/Directory/)).toBe('true');

      // Palette link to the gensets tab again: the ?tab= param changes back, so the tab must follow
      nav.params = new URLSearchParams('tab=gensets');
      rerender(<SitesWorkspace {...props} initialTab="gensets" />);
      expect(selected(/Gensets/)).toBe('true');
    });

    it('closes the genset tab when only location management remains available', () => {
      const { rerender } = render(<SitesWorkspace {...props} initialTab="gensets" />);
      expect(selected(/Gensets/)).toBe('true');
      rerender(<SitesWorkspace {...props} initialTab="gensets" canManageGensets={false} />);
      expect(screen.queryByRole('tab', { name: /Gensets/ })).toBeNull();
      expect(selected(/Directory/)).toBe('true');
      expect(selected(/Sites & Locations/)).toBe('false');
    });

    it('never lets a read-only role reach a management tab through the URL', () => {
      const { rerender } = render(<SitesWorkspace {...props} canManageAssets={false} canManageGensets={false} initialTab={null} />);
      nav.params = new URLSearchParams('tab=gensets');
      rerender(<SitesWorkspace {...props} canManageAssets={false} canManageGensets={false} initialTab="gensets" />);
      expect(screen.queryByRole('tab', { name: /Gensets/ })).toBeNull();
      expect(screen.getByRole('heading', { name: /Sites & Wells Directory/i })).toBeInTheDocument();
    });
  });
});
