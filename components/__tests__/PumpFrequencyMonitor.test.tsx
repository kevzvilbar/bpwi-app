import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PrintableActivityReport from '@/components/PrintableActivityReport';
import PumpFrequencyChart from '@/components/pump/PumpFrequencyChart';
import PumpFrequencyMonitorModal from '@/components/pump/PumpFrequencyMonitorModal';
import { buildPumpFreqTimeline } from '@/lib/pump-freq-timeline';
import type { DailyActivityRow } from '@/lib/activity-types';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const PAVIA = (id: string, h: number, raw: number, booster: number, dist: number) => ({
  id,
  site_or_well: 'Pavia Plant',
  started_at: hoursAgo(h),
  created_at: hoursAgo(h),
  details: { vfdRawPumpFreqHz: raw, vfdBoosterClarifierMmfFreqHz: booster, vfdDistributionPumpFreqHz: dist },
});
const HISTORY = [
  PAVIA('h1', 72, 57, 46, 45),
  PAVIA('h2', 30, 57, 46, 45),
  PAVIA('cur', 2, 57, 44.5, 42),
  { id: 'w1', site_or_well: 'Wakeboard Plant', started_at: hoursAgo(5), created_at: hoursAgo(5), details: { vfdDistributionPumpFreqHz: 40 } },
  { id: 'no', site_or_well: 'Wakeboard Well 1', started_at: hoursAgo(5), created_at: hoursAgo(5), details: { vfdSetFreqHz: 30 } },
];

vi.mock('@/lib/supabase/client', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'gte', 'lte', 'order']) chain[m] = () => chain;
  chain.limit = () => Promise.resolve({ data: HISTORY, error: null });
  chain.maybeSingle = () => Promise.resolve({ data: null, error: null });
  return { supabaseBrowser: () => ({ from: () => chain }) };
});

const SPECS = [
  { key: 'a', label: 'Raw Pump' },
  { key: 'b', label: 'Distribution Pump' },
];

describe('PumpFrequencyChart', () => {
  it('lists each change with from and to values, newest first', () => {
    const tl = buildPumpFreqTimeline(
      [
        { id: 'x', at: '2026-12-09T00:00:00Z', details: { a: 57, b: 45 } },
        { id: 'y', at: '2026-12-09T04:00:00Z', details: { a: 57, b: 42 } },
        { id: 'z', at: '2026-12-09T08:00:00Z', details: { a: 55, b: 42 } },
      ],
      SPECS,
    );
    render(<PumpFrequencyChart timeline={tl} />);
    const cells = screen.getAllByText(/→/).map((c) => c.textContent);
    expect(cells).toEqual(['57 → 55 Hz', '45 → 42 Hz']);
    expect(screen.getByRole('img', { name: /Raw Pump, Distribution Pump/ })).toBeInTheDocument();
  });

  it('says so when nothing changed, and renders nothing without data', () => {
    const flat = buildPumpFreqTimeline([{ id: 'x', at: '2026-12-09T00:00:00Z', details: { a: 57 } }], SPECS);
    const { container, rerender } = render(<PumpFrequencyChart timeline={flat} />);
    expect(screen.getByText(/No frequency changes recorded/)).toBeInTheDocument();
    rerender(<PumpFrequencyChart timeline={buildPumpFreqTimeline([], SPECS)} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PumpFrequencyMonitorModal', () => {
  it('shows Pavia Plant first with all three pumps, latest values and changes', async () => {
    render(<PumpFrequencyMonitorModal open onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText('44.5 Hz')).toBeInTheDocument());
    expect(screen.getByText('42 Hz')).toBeInTheDocument();
    expect(screen.getByText('57 Hz')).toBeInTheDocument();
    expect(screen.getByText('46 → 44.5 Hz')).toBeInTheDocument();
    // Only sites with VFDs are offered; Wakeboard Well 1 has none.
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Pavia Plant', 'Wakeboard Plant']);
  });

  it('narrows to 24 hours and switches site', async () => {
    render(<PumpFrequencyMonitorModal open onClose={() => {}} />);
    await waitFor(() => expect(screen.getByText('44.5 Hz')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: '24 hours' }));
    // Only the reading from 2 h ago remains, so there is no change to list.
    expect(screen.getByText(/No frequency changes recorded/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Site'), { target: { value: 'Wakeboard Plant' } });
    expect(screen.getByText('40 Hz')).toBeInTheDocument();
  });

  it('renders nothing while closed', () => {
    const { container } = render(<PumpFrequencyMonitorModal open={false} onClose={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PrintableActivityReport', () => {
  it('does not include the pump frequency timeline', async () => {
    const act = {
      id: 'cur',
      organization_id: 'org-1',
      activity_date: '2026-12-09',
      logged_by: 'u-op',
      lead_operator_id: 'op-1',
      crew_operator_ids: [],
      shift_type_id: null,
      area_code_id: null,
      site_or_well: 'Pavia Plant',
      block_lot: null,
      activity_type: 'pump_monitoring',
      pm_task_id: null,
      status: 'submitted',
      started_at: '2026-12-09T08:28:00Z',
      completed_at: '2026-12-09T08:32:00Z',
      gps_lat: null,
      gps_lng: null,
      notes: null,
      details: HISTORY[2]!.details,
      photo_urls: [],
      photo_storage_paths: [],
      photos_expires_at: null,
      photos_purged_at: null,
      verified_by: null,
      verified_at: null,
      review_note: null,
      created_at: '2026-12-09T08:28:00Z',
      updated_at: '2026-12-09T08:32:00Z',
      signature_data: null,
      prepared_signature_data: null,
      verified_signature_data: null,
    } as DailyActivityRow;
    render(
      <PrintableActivityReport
        mode="activity"
        orgName="BP Waterworks, Inc."
        activity={act}
        operators={[{ id: 'op-1', full_name: 'Exo John Rogador', position: null }]}
        areas={[]}
        shifts={[]}
        onClose={() => {}}
      />,
    );
    await waitFor(() => expect(screen.getByText('Raw Pump Set Freq. (Hz)')).toBeInTheDocument());
    expect(screen.queryByText(/Pump Frequency Timeline/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Set frequency over time/ })).not.toBeInTheDocument();
  });
});
