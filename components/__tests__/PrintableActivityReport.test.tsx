import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PrintableActivityReport from '@/components/PrintableActivityReport';
import type { DailyActivityRow } from '@/lib/activity-types';
import type { ActivityProfileLookup } from '@/lib/activity-report-parameters';

const maybeSingleMock = vi.fn<() => Promise<{ data: ActivityProfileLookup | null; error: null }>>();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table === 'user_profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: maybeSingleMock,
            }),
          }),
        };
      }
      if (table === 'daily_activities') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { signature_data: null }, error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table mock: ${table}`);
    },
  }),
}));

const BASE_ACT: DailyActivityRow = {
  id: '8812cf34-0000-0000-0000-000000000001',
  organization_id: 'org-1',
  activity_date: '2026-11-30',
  logged_by: 'u-op',
  lead_operator_id: 'op-1',
  crew_operator_ids: [],
  shift_type_id: 'sh-1',
  area_code_id: 'ar-1',
  site_or_well: 'Pavia Plant',
  block_lot: null,
  activity_type: 'backwash',
  pm_task_id: null,
  status: 'verified',
  started_at: '2026-11-29T17:00:00Z',
  completed_at: '2026-11-29T18:15:00Z',
  gps_lat: 10.772553,
  gps_lng: 122.518792,
  notes: null,
  details: {
    filterUnit: 'Pavia Plant',
    waterClarity: 'Clear',
    backwashDurationMin: 75,
    backwashPressureInPsi: 25,
    backwashPressureOutPsi: 18,
    productTurbidityEndNtu: 0.11,
    productTurbidityStartNtu: 0.45,
  },
  photo_urls: [],
  photo_storage_paths: [],
  photos_expires_at: null,
  photos_purged_at: null,
  verified_by: 'u-kv',
  verified_at: '2026-11-30T23:05:00Z',
  review_note: null,
  is_sample: false,
  created_at: '2026-11-29T18:15:00Z',
  updated_at: '2026-11-30T23:05:00Z',
};

const OPERATORS = [{ id: 'op-1', full_name: 'Exo John Rogador', position: 'Plant Operator' }];
const AREAS = [{ id: 'ar-1', code: 'PL', name: 'Plant Operations' }];
const SHIFTS = [{ id: 'sh-1', code: '12-8', description: '12:00 AM - 8:00 AM' }];
const PROFILES: ActivityProfileLookup[] = [
  { id: 'u-kv', full_name: 'Kevin Vilbar', job_title: 'Operations Head', role: 'manager' },
];

describe('PrintableActivityReport parameter labels & verifier attribution', () => {
  beforeEach(() => {
    maybeSingleMock.mockReset();
    maybeSingleMock.mockResolvedValue({ data: null, error: null });
  });

  it('prints form-matched backwash labels in exact order and shows verifier Kevin Vilbar', () => {
    const { container } = render(
      <PrintableActivityReport
        mode="activity"
        orgName="BP Waterworks, Inc."
        activity={BASE_ACT}
        operators={OPERATORS}
        profiles={PROFILES}
        areas={AREAS}
        shifts={SHIFTS}
        onClose={vi.fn()}
      />,
    );

    const paramCells = Array.from(container.querySelectorAll('table tbody tr td:first-child')).map((el) =>
      el.textContent?.trim(),
    );
    expect(paramCells).toEqual([
      'Filter Unit',
      'Duration (mins)',
      'Pressure In — Before Backwash (PSI)',
      'Pressure Out — Before Backwash (PSI)',
      'Discharge Clarity',
      'Product Turbidity — Start (NTU)',
      'Product Turbidity — End (NTU)',
    ]);

    expect(screen.getAllByText(/Kevin Vilbar/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Checked / Verified By')).toBeInTheDocument();
  });

  it('does not print Checked / Verified By name when status is flagged or submitted', () => {
    const { rerender } = render(
      <PrintableActivityReport
        mode="activity"
        orgName="BP Waterworks, Inc."
        activity={{ ...BASE_ACT, status: 'flagged' }}
        operators={OPERATORS}
        profiles={PROFILES}
        areas={AREAS}
        shifts={SHIFTS}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Kevin Vilbar/)).not.toBeInTheDocument();

    rerender(
      <PrintableActivityReport
        mode="activity"
        orgName="BP Waterworks, Inc."
        activity={{ ...BASE_ACT, status: 'submitted', verified_by: null, verified_at: null }}
        operators={OPERATORS}
        profiles={PROFILES}
        areas={AREAS}
        shifts={SHIFTS}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Kevin Vilbar/)).not.toBeInTheDocument();
  });

  it('fetches verifier name via client fallback when profiles prop is omitted', async () => {
    maybeSingleMock.mockResolvedValueOnce({
      data: { id: 'u-kv', full_name: 'Kevin Vilbar', job_title: 'Operations Head', role: 'manager' },
      error: null,
    });

    render(
      <PrintableActivityReport
        mode="activity"
        orgName="BP Waterworks, Inc."
        activity={BASE_ACT}
        operators={OPERATORS}
        areas={AREAS}
        shifts={SHIFTS}
        onClose={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getAllByText(/Kevin Vilbar/).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('prints verifier Kevin Vilbar across meter_test, flushing_volume, leak_volume_loss, tank_cleaning, and well_pull_out sheets', () => {
    const cases: Array<{
      mode: 'meter_test' | 'flushing_volume' | 'leak_volume_loss' | 'tank_cleaning' | 'well_pull_out';
      activityType: string;
      details: Record<string, unknown>;
    }> = [
      {
        mode: 'meter_test',
        activityType: 'meter_test',
        details: { accountNumber: '001002003004', accountName: 'Juan', avgErr: 1.2, verdict: 'Passed', recommendation: 'Retain' },
      },
      {
        mode: 'flushing_volume',
        activityType: 'flushing',
        details: { flushingMeterStatus: 'metered', flushingInitialRead: 100, flushingFinalRead: 125, blowOffs: [] },
      },
      {
        mode: 'leak_volume_loss',
        activityType: 'leak_repair',
        details: { pipeSize: '50mm', leakType: 'Mainline', usedMaterials: [] },
      },
      {
        mode: 'tank_cleaning',
        activityType: 'tank_cleaning',
        details: { tankId: 'Tank 1', tankType: 'Ground Reservoir' },
      },
      {
        mode: 'well_pull_out',
        activityType: 'well_pull_out',
        details: { reasonOfPullout: 'Pump replacement' },
      },
    ];

    for (const c of cases) {
      const { unmount } = render(
        <PrintableActivityReport
          mode={c.mode}
          orgName="BP Waterworks, Inc."
          activity={{ ...BASE_ACT, activity_type: c.activityType, details: c.details }}
          operators={OPERATORS}
          profiles={PROFILES}
          areas={AREAS}
          shifts={SHIFTS}
          onClose={vi.fn()}
        />,
      );
      expect(screen.getAllByText(/Kevin Vilbar/).length, c.mode).toBeGreaterThanOrEqual(1);
      unmount();
    }
  });

  it('renders prepared and verified signature images only when verified', () => {
    const prepSig = 'data:image/png;base64,PREP';
    const verSig = 'data:image/png;base64,VERIF';

    const { rerender } = render(
      <PrintableActivityReport
        mode="activity"
        orgName="BP Waterworks, Inc."
        activity={{
          ...BASE_ACT,
          status: 'verified',
          prepared_signature_data: prepSig,
          verified_signature_data: verSig,
        }}
        operators={OPERATORS}
        profiles={PROFILES}
        areas={AREAS}
        shifts={SHIFTS}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByAltText('Prepared by signature')).toHaveAttribute('src', prepSig);
    expect(screen.getByAltText('Verified by signature')).toHaveAttribute('src', verSig);

    rerender(
      <PrintableActivityReport
        mode="activity"
        orgName="BP Waterworks, Inc."
        activity={{
          ...BASE_ACT,
          status: 'submitted',
          verified_by: null,
          verified_at: null,
          prepared_signature_data: prepSig,
          verified_signature_data: verSig,
        }}
        operators={OPERATORS}
        profiles={PROFILES}
        areas={AREAS}
        shifts={SHIFTS}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByAltText('Prepared by signature')).toHaveAttribute('src', prepSig);
    expect(screen.queryByAltText('Verified by signature')).not.toBeInTheDocument();
  });
});
