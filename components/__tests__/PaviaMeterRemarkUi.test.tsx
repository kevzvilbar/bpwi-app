// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PaviaMeterRemarkStrip from '@/components/pavia-plant/PaviaMeterRemarkStrip';
import PaviaIntakeDistributionKpis from '@/components/pavia-plant/PaviaIntakeDistributionKpis';
import { getBrokenMeterRemarks, type PaviaMeterRemarkRow } from '@/lib/pavia-meter-remarks';

const remark = (over: Partial<PaviaMeterRemarkRow>): PaviaMeterRemarkRow => ({
  id: 'r',
  organization_id: 'org',
  meter_key: 'distribution_m3',
  remark_date: '2026-12-03',
  status: 'damaged',
  note: 'Waiting for meter replacement request',
  confirmed_by: 'u',
  confirmed_at: '2026-12-03T01:00:00Z',
  resolved_at: null,
  resolved_by: null,
  resolved_via: null,
  resolved_activity_id: null,
  resolved_reading_id: null,
  resolution_note: null,
  created_at: '2026-12-03T01:00:00Z',
  updated_at: '2026-12-03T01:00:00Z',
  ...over,
});

const two = [remark({ id: 'a', meter_key: 'distribution_m3' }), remark({ id: 'b', meter_key: 'intake_raw_m3' })];

function setWidth(px: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: px });
}

const props = { canConfirmRemarks: true, canLogRepair: true, onInspectRemark: () => {}, onLogMeterRepair: () => {}, onCreateJobOrder: () => {} };

describe('PaviaMeterRemarkStrip on a phone', () => {
  afterEach(() => {
    cleanup();
    setWidth(1024);
  });

  it('starts as one summary line when several meters are flagged, and expands on tap', async () => {
    setWidth(390);
    render(<PaviaMeterRemarkStrip remarks={two} {...props} />);
    const summary = screen.getByRole('button', { name: /2 meters flagged/i });
    expect(summary).toHaveAttribute('aria-expanded', 'false');
    expect(summary).toHaveTextContent('Distribution · Intake');
    expect(summary).toHaveTextContent('Damaged');
    expect(screen.queryByRole('button', { name: 'Manage Distribution remark' })).not.toBeInTheDocument();

    await userEvent.click(summary);
    expect(summary).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Manage Distribution remark' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log repair for Intake' })).toBeInTheDocument();
  });

  it('shows every meter with its actions on a wide screen', () => {
    setWidth(1280);
    render(<PaviaMeterRemarkStrip remarks={two} {...props} />);
    expect(screen.getByRole('button', { name: /2 meters flagged/i })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Manage Intake remark' })).toBeInTheDocument();
  });

  it('a single flagged meter has no summary row, even on a phone', () => {
    setWidth(390);
    render(<PaviaMeterRemarkStrip remarks={[two[0]]} {...props} />);
    expect(screen.queryByRole('button', { name: /meters flagged/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage Distribution remark' })).toBeInTheDocument();
  });
});

describe('Intake and Distribution tiles with a damaged meter', () => {
  afterEach(() => cleanup());

  const totals = (over: Record<string, number | null>) =>
    ({
      distributionM3: 0,
      intakeRawM3: 0,
      belcyCommercialM3: 3,
      belcyCommercialDaysCount: 1,
      freeWaterM3: 0,
      totalDeliveredM3: 3,
      recoveryPct: null,
      distributionRecoveryPct: null,
      ...over,
    }) as never;

  const renderTiles = (t: never, remarks = two) =>
    render(<PaviaIntakeDistributionKpis totals={t} distSeries={[]} intakeSeries={[]} brokenMeters={getBrokenMeterRemarks(remarks)} />);
  const tileValues = (c: HTMLElement) => [...c.querySelectorAll('.stat-value')].map((el) => el.textContent);

  it('says "No reading" with the open remark instead of 0 m³', () => {
    const { container } = renderTiles(totals({}));
    expect(tileValues(container)).toEqual(['No reading', 'No reading']);
    expect(screen.getAllByText(/Meter damaged since .*3 Dec$/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/recovery not available/)).toBeInTheDocument();
    // Other metered volumes in the same tile stay visible.
    // Belcy 3 m³ and Total Delivered 3 m³
    expect(screen.getAllByText('3 m³', { selector: 'strong' })).toHaveLength(2);
  });

  it('keeps a real total when the damaged meter did record volume', () => {
    const { container } = renderTiles(totals({ distributionM3: 120 }));
    expect(tileValues(container)[0]).toBe('120 m³');
    expect(screen.getAllByText(/Meter damaged since/).length).toBeGreaterThanOrEqual(1);
  });

  it('shows a plain zero when nothing is flagged', () => {
    const { container } = render(<PaviaIntakeDistributionKpis totals={totals({})} distSeries={[]} intakeSeries={[]} />);
    expect(tileValues(container)).toEqual(['0 m³', '0 m³']);
    expect(screen.queryByText('No reading')).not.toBeInTheDocument();
  });
});
