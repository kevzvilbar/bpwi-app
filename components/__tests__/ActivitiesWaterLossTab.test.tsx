import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ActivitiesWaterLossTab from '@/components/ActivitiesWaterLossTab';
import type { WaterLossRawRow } from '@/lib/water-loss-tabulation';

type QueryResult<T = unknown> = Promise<{ data: T; error: { message: string } | null }>;

const recordedFilters: Array<{ op: string; args: unknown[] }> = [];
const rangeMock = vi.fn<() => QueryResult<WaterLossRawRow[]>>();

const queryChain = {
  eq: (...args: unknown[]) => {
    recordedFilters.push({ op: 'eq', args });
    return queryChain;
  },
  in: (...args: unknown[]) => {
    recordedFilters.push({ op: 'in', args });
    return queryChain;
  },
  gte: (...args: unknown[]) => {
    recordedFilters.push({ op: 'gte', args });
    return queryChain;
  },
  lte: (...args: unknown[]) => {
    recordedFilters.push({ op: 'lte', args });
    return queryChain;
  },
  order: () => queryChain,
  range: () => rangeMock(),
};

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table === 'daily_activities') {
        return {
          select: () => queryChain,
        };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

const OPERATORS = [
  { id: 'op-1', full_name: 'Alice Santos', position: 'Senior Operator' },
  { id: 'op-2', full_name: 'Bob Reyes', position: 'Operator' },
];

const PROFILES = [
  { id: 'prof-1', full_name: 'Kevin Vilbar', job_title: 'Operations Supervisor', role: 'admin' },
];

const AREAS = [
  { id: 'a-pl', code: 'PL', name: 'Plant Operations', category: 'station', sub_sites: ['Pavia Plant', 'Wakeboard Plant'] },
  { id: 'a-fd', code: 'FD', name: 'Field Operations', category: 'station', sub_sites: ['BAR Phase 2'] },
];

const PM_LOCATIONS = [
  { id: 'loc-1', name: 'Pavia Plant', sort_order: 0 },
  { id: 'loc-2', name: 'Wakeboard Plant', sort_order: 1 },
  { id: 'loc-3', name: 'BAR Phase 2', sort_order: 2 },
];

const SAMPLE_ROWS: WaterLossRawRow[] = [
  {
    id: 'row-bw-pavia',
    activity_date: '2026-12-01',
    activity_type: 'backwash',
    status: 'verified',
    area_code_id: 'a-pl',
    site_or_well: 'Pavia Plant',
    lead_operator_id: 'op-1',
    verified_by: 'prof-1',
    details: {
      backwashVolumeMode: 'metered',
      backwashMeterBefore: 100,
      backwashMeterAfter: 118.5,
    },
    is_sample: false,
  },
  {
    id: 'row-fl-pavia',
    activity_date: '2026-12-01',
    activity_type: 'flushing',
    status: 'submitted',
    area_code_id: 'a-pl',
    site_or_well: 'Pavia Plant',
    lead_operator_id: 'op-2',
    details: {
      flushingMeterStatus: 'metered',
      flushingInitialRead: 500,
      flushingFinalRead: 511.5,
    },
    is_sample: false,
  },
  {
    id: 'row-fl-bar',
    activity_date: '2026-12-02',
    activity_type: 'flushing',
    status: 'verified',
    area_code_id: 'a-fd',
    site_or_well: 'BAR Phase 2',
    lead_operator_id: 'op-2',
    verified_by: 'prof-1',
    details: {
      flushingMeterStatus: 'metered',
      flushingInitialRead: 200,
      flushingFinalRead: 220,
    },
    is_sample: false,
  },
  {
    id: 'row-bw-wakeboard',
    activity_date: '2026-12-02',
    activity_type: 'backwash',
    status: 'verified',
    area_code_id: 'a-pl',
    site_or_well: 'Wakeboard Plant',
    lead_operator_id: 'op-1',
    verified_by: 'prof-1',
    details: {
      backwashVolumeMode: 'orifice',
      backwashPipeDiameterMm: 50,
      backwashOrificePressurePsi: 15,
      backwashDischargeCoeff: 0.6,
      backwashDurationMin: 30,
    },
    is_sample: false,
  },
];

describe('ActivitiesWaterLossTab', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.clearAllMocks();
    recordedFilters.length = 0;
    rangeMock.mockResolvedValue({ data: SAMPLE_ROWS, error: null });
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it('loads non-sample Backwash & Flushing logs and renders grouped-by-location summary and detail tables', async () => {
    render(
      <ActivitiesWaterLossTab
        anchorDate="2026-12-02"
        orgName="BP Waterworks, Inc."
        operators={OPERATORS}
        profiles={PROFILES}
        areas={AREAS}
        pmLocations={PM_LOCATIONS}
      />,
    );

    await screen.findByText(/Water Loss by Location \(3\)/i);

    expect(recordedFilters).toContainEqual({ op: 'eq', args: ['is_sample', false] });
    expect(recordedFilters).toContainEqual({ op: 'in', args: ['activity_type', ['backwash', 'flushing']] });
    expect(recordedFilters).toContainEqual({ op: 'gte', args: ['activity_date', '2026-12-01'] });
    expect(recordedFilters).toContainEqual({ op: 'lte', args: ['activity_date', '2026-12-31'] });

    expect(screen.getByText(/Detailed Backwash & Flushing Logs \(4\)/i)).toBeInTheDocument();
    expect(screen.getAllByText('Pavia Plant').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('BAR Phase 2').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Wakeboard Plant').length).toBeGreaterThanOrEqual(2);
  });

  it('filters separately by Backwash or Flushing, by Location, and by Verified status', async () => {
    const user = userEvent.setup();
    render(
      <ActivitiesWaterLossTab
        anchorDate="2026-12-02"
        orgName="BP Waterworks, Inc."
        operators={OPERATORS}
        profiles={PROFILES}
        areas={AREAS}
        pmLocations={PM_LOCATIONS}
      />,
    );

    await screen.findByText(/Water Loss by Location \(3\)/i);

    // Filter to Flushing only
    await user.click(screen.getByRole('tab', { name: 'Flushing' }));
    expect(screen.getByText(/Water Loss by Location \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Detailed Backwash & Flushing Logs \(2\)/i)).toBeInTheDocument();
    expect(screen.getAllByText('31.50 m³').length).toBeGreaterThanOrEqual(2);

    // Filter to Backwash only
    await user.click(screen.getByRole('tab', { name: 'Backwash' }));
    expect(screen.getByText(/Water Loss by Location \(2\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Detailed Backwash & Flushing Logs \(2\)/i)).toBeInTheDocument();

    // Switch back to All, then click Pavia Plant row in summary table to isolate Pavia Plant
    await user.click(screen.getByRole('tab', { name: /All \(Backwash \+ Flushing\)/i }));
    const summaryHeading = screen.getByText(/Water Loss by Location \(3\)/i);
    const summaryCard = summaryHeading.closest('.card') as HTMLElement;
    await user.click(within(summaryCard).getByText('Pavia Plant'));

    expect(screen.getByText(/Water Loss by Location \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Detailed Backwash & Flushing Logs \(2\)/i)).toBeInTheDocument();

    // Filter to Verified Only inside Pavia Plant -> keeps only Backwash (18.50 m³)
    await user.selectOptions(screen.getByLabelText(/Filter by status/i), 'verified');
    expect(screen.getByText(/Detailed Backwash & Flushing Logs \(1\)/i)).toBeInTheDocument();
    expect(screen.getAllByText('18.50 m³').length).toBeGreaterThanOrEqual(2);
  });

  it('opens Printable Water Loss Report modal and exports CSV safely', async () => {
    const user = userEvent.setup();
    let capturedBlob: Blob | null = null;
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      capturedBlob = blob as Blob;
      return 'blob:water-loss-csv';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(
      <ActivitiesWaterLossTab
        anchorDate="2026-12-02"
        orgName="BP Waterworks, Inc."
        operators={OPERATORS}
        profiles={PROFILES}
        areas={AREAS}
        pmLocations={PM_LOCATIONS}
      />,
    );

    await screen.findByText(/Water Loss by Location \(3\)/i);

    await user.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(capturedBlob).not.toBeNull();
    const csvText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(capturedBlob!);
    });
    expect(csvText).toContain('SUMMARY BY LOCATION');
    expect(csvText).toContain('Pavia Plant');
    expect(csvText).toContain('18.50');
    expect(csvText).toContain('11.50');

    await user.click(screen.getByRole('button', { name: /Print \/ Save PDF/i }));
    const dialog = await screen.findByRole('dialog', { name: /Printable Water Loss Tabulation Report/i });
    await within(dialog).findByText('WATER LOSS TABULATION REPORT');
    expect(within(dialog).getByText('1. WATER LOSS SUMMARY BY LOCATION')).toBeInTheDocument();
    expect(within(dialog).getByText('2. DETAILED BACKWASH & FLUSHING LOGS')).toBeInTheDocument();

    await waitFor(() => {
      expect(within(dialog).getByText('GRAND TOTAL')).toBeInTheDocument();
    });
  });
});
