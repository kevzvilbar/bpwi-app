import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import RootLoading from '@/app/loading';
import ActivitiesLoading from '@/app/activities/loading';
import AnalyticsLoading from '@/app/analytics/loading';
import CallSheetLoading from '@/app/call-sheet/loading';
import FieldLoading from '@/app/field/loading';
import GenerateLoading from '@/app/generate/loading';
import InventoryLoading from '@/app/inventory/loading';
import LeaveLoading from '@/app/leave/loading';
import MobileLoading from '@/app/mobile/loading';
import NwrbLoading from '@/app/nwrb/loading';
import OperatorsLoading from '@/app/operators/loading';
import OrgChartLoading from '@/app/org-chart/loading';
import PaviaPlantLoading from '@/app/pavia-plant/loading';
import PmLoading from '@/app/pm/loading';
import ReportsLoading from '@/app/reports/loading';
import RequestsLoading from '@/app/requests/loading';
import SitesLoading from '@/app/sites/loading';
import SiteDetailLoading from '@/app/sites/[site]/loading';

const ROUTE_SKELETONS = [
  { route: '/', Component: RootLoading, label: 'Loading schedule' },
  { route: '/activities', Component: ActivitiesLoading, label: 'Loading daily activities' },
  { route: '/analytics', Component: AnalyticsLoading, label: 'Loading analytics' },
  { route: '/call-sheet', Component: CallSheetLoading, label: 'Loading standby call sheet' },
  { route: '/field', Component: FieldLoading, label: 'Loading field workspace' },
  { route: '/generate', Component: GenerateLoading, label: 'Loading schedule generator' },
  { route: '/inventory', Component: InventoryLoading, label: 'Loading consumables inventory' },
  { route: '/leave', Component: LeaveLoading, label: 'Loading leave records' },
  { route: '/mobile', Component: MobileLoading, label: 'Loading tasks and logs' },
  { route: '/nwrb', Component: NwrbLoading, label: 'Loading NWRB quarterly extraction' },
  { route: '/operators', Component: OperatorsLoading, label: 'Loading operators and setup' },
  { route: '/org-chart', Component: OrgChartLoading, label: 'Loading organization chart' },
  { route: '/pavia-plant', Component: PaviaPlantLoading, label: 'Loading Pavia Plant operations' },
  { route: '/pm', Component: PmLoading, label: 'Loading PM planner' },
  { route: '/reports', Component: ReportsLoading, label: 'Loading accomplishment reports' },
  { route: '/requests', Component: RequestsLoading, label: 'Loading change requests' },
  { route: '/sites', Component: SitesLoading, label: 'Loading sites and wells directory' },
  { route: '/sites/[site]', Component: SiteDetailLoading, label: 'Loading site details' },
] as const;

describe('Route Loading Skeletons', () => {
  it.each(ROUTE_SKELETONS)(
    'renders accessible busy status and shimmer placeholders for $route',
    ({ Component, label }) => {
      const { container } = render(<Component />);
      const status = screen.getByRole('status', { name: label });
      expect(status).toHaveAttribute('aria-busy', 'true');
      expect(status).toHaveAttribute('aria-live', 'polite');
      expect(screen.getByText(`${label}…`)).toHaveClass('sr-only');

      const placeholders = container.querySelectorAll('.skeleton');
      expect(placeholders.length).toBeGreaterThanOrEqual(3);
      for (const el of placeholders) {
        expect(el).toHaveAttribute('aria-hidden', 'true');
      }
    },
  );
});
