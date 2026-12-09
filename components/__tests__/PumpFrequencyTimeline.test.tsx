import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PrintableActivityReport from '@/components/PrintableActivityReport';
import PumpFrequencyTimeline from '@/components/print/PumpFrequencyTimeline';
import { buildPumpFreqTimeline } from '@/lib/pump-freq-timeline';
import type { DailyActivityRow } from '@/lib/activity-types';

const HISTORY = [
  { id: 'h1', started_at: '2026-12-09T00:00:00Z', created_at: '2026-12-09T00:00:00Z', details: { vfdRawPumpFreqHz: 57, vfdBoosterClarifierMmfFreqHz: 46, vfdDistributionPumpFreqHz: 45 } },
  { id: 'cur', started_at: '2026-12-09T08:28:00Z', created_at: '2026-12-09T08:28:00Z', details: { vfdRawPumpFreqHz: 57, vfdBoosterClarifierMmfFreqHz: 44.5, vfdDistributionPumpFreqHz: 42 } },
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

describe('PumpFrequencyTimeline', () => {
  it('lists each frequency change with from and to values', () => {
    const tl = buildPumpFreqTimeline(
      [
        { id: 'x', at: '2026-12-09T00:00:00Z', details: { a: 57, b: 45 } },
        { id: 'y', at: '2026-12-09T04:00:00Z', details: { a: 57, b: 42 } },
      ],
      SPECS,
    );
    render(<PumpFrequencyTimeline timeline={tl} currentActivityId="y" windowLabel="Pavia Plant · last 7 days" />);
    expect(screen.getByText('Pump Frequency Timeline')).toBeInTheDocument();
    expect(screen.getByText('45 → 42 Hz')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Raw Pump, Distribution Pump/ })).toBeInTheDocument();
  });

  it('says so when nothing changed, and renders nothing without data', () => {
    const flat = buildPumpFreqTimeline(
      [{ id: 'x', at: '2026-12-09T00:00:00Z', details: { a: 57 } }],
      SPECS,
    );
    const { container, rerender } = render(<PumpFrequencyTimeline timeline={flat} currentActivityId="x" windowLabel="w" />);
    expect(screen.getByText(/No frequency changes recorded/)).toBeInTheDocument();
    rerender(<PumpFrequencyTimeline timeline={buildPumpFreqTimeline([], SPECS)} currentActivityId="x" windowLabel="w" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PrintableActivityReport pump timeline', () => {
  it('shows the frequency timeline for a Pavia pump_monitoring report', async () => {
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
      details: HISTORY[1]!.details,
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
    await waitFor(() => expect(screen.getByText('Pump Frequency Timeline')).toBeInTheDocument());
    expect(screen.getAllByText('Booster Clarifier→MMF').length).toBeGreaterThan(0);
    expect(screen.getByText('46 → 44.5 Hz')).toBeInTheDocument();
    expect(screen.getByText('45 → 42 Hz')).toBeInTheDocument();
  });
});
