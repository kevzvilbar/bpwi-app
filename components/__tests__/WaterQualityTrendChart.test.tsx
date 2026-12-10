import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import WaterQualityTrendChart from '@/components/WaterQualityTrendChart';
import type { WaterQualityTrendPoint } from '@/lib/water-quality';

const pt = (date: string, value: number | null, rawValue: number | null = null): WaterQualityTrendPoint => ({
  date,
  value,
  rawValue,
  sourceLabels: ['Pavia Plant Logs'],
  sampleCount: 1,
});

// Mirrors the reported dashboard: 8 days of product turbidity, a single raw intake reading on the last day.
const TURBIDITY_POINTS = [
  pt('2026-12-03', 0.6),
  pt('2026-12-04', 1.06),
  pt('2026-12-05', 1.0),
  pt('2026-12-06', 0.5),
  pt('2026-12-07', 0.55),
  pt('2026-12-08', 0.7),
  pt('2026-12-09', 0.45),
  pt('2026-12-10', 1.0, 17),
];

function turbidity(over: Partial<React.ComponentProps<typeof WaterQualityTrendChart>> = {}) {
  return (
    <WaterQualityTrendChart
      title="Daily Turbidity Trend (NTU)"
      unit="NTU"
      decimals={2}
      mode="dual"
      points={TURBIDITY_POINTS}
      pnsdwLimit={5}
      pnsdwLabel="PNSDW 5.0 NTU"
      allowProductFocusToggle
      {...over}
    />
  );
}

describe('WaterQualityTrendChart: removal percentage', () => {
  it('compares raw and product on the SAME days, not the raw average against an 8-day product average', () => {
    render(turbidity());
    // Only 12-10 has both: (17 - 1.00) / 17 = 94.1%. The old all-days average gave 95.3% (17 vs 0.79).
    expect(screen.getByText(/94\.1% removal/)).toBeInTheDocument();
    expect(screen.queryByText(/95\.3% removal/)).toBeNull();
  });

  it('says how many days were paired when some raw readings have no product reading that day', () => {
    render(
      turbidity({
        points: [pt('2026-12-08', 1.0, 10), pt('2026-12-09', null, 30), pt('2026-12-10', 2.0, 20)],
      }),
    );
    // paired days: 12-08 (10 -> 1.0) and 12-10 (20 -> 2.0) => raw avg 15, product avg 1.5 => 90.0%
    expect(screen.getByText(/90\.0% removal · 2 paired days/)).toBeInTheDocument();
  });

  it('shows no removal when no day has both readings', () => {
    render(turbidity({ points: [pt('2026-12-09', 0.8), pt('2026-12-10', null, 15)] }));
    expect(screen.queryByText(/removal/)).toBeNull();
  });
});

describe('WaterQualityTrendChart: selected day', () => {
  const readout = () => document.querySelector('.wq-readout') as HTMLElement;

  it('starts on the latest day, follows the pointer, and returns to the latest day when it leaves', async () => {
    const user = userEvent.setup();
    render(turbidity());
    expect(within(readout()).getByText(/10 Dec/)).toBeInTheDocument();

    const day8 = screen.getByRole('button', { name: /8 Dec/ });
    await user.hover(day8);
    expect(within(readout()).getByText(/8 Dec/)).toBeInTheDocument();

    // Before the fix the readout stayed on 8 Dec while "Latest" said 1.00 NTU from 10 Dec
    await user.unhover(day8);
    expect(within(readout()).getByText(/10 Dec/)).toBeInTheDocument();
    expect(within(readout()).queryByText(/8 Dec/)).toBeNull();
  });

  it('keeps a clicked day pinned after the pointer leaves, and unpins on a second click', async () => {
    const user = userEvent.setup();
    render(turbidity());
    const day8 = screen.getByRole('button', { name: /8 Dec/ });
    await user.click(day8);
    await user.unhover(day8);
    expect(within(readout()).getByText(/8 Dec/)).toBeInTheDocument();

    await user.click(day8);
    await user.unhover(day8);
    expect(within(readout()).getByText(/10 Dec/)).toBeInTheDocument();
  });

  it('keeps the pinned DAY (not its position) when Product Focus changes which days are plotted', async () => {
    const user = userEvent.setup();
    render(
      turbidity({
        // 12-07 has only a raw reading, so Product Focus removes it and shifts every later position by one
        points: [pt('2026-12-07', null, 12), pt('2026-12-08', 0.7), pt('2026-12-10', 1.0, 17)],
      }),
    );
    await user.click(screen.getByRole('button', { name: /8 Dec/ }));
    expect(within(readout()).getByText(/8 Dec/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Product Focus' }));
    // by position the old code would now point at 10 Dec
    expect(within(readout()).getByText(/8 Dec/)).toBeInTheDocument();
    expect(within(readout()).queryByText(/10 Dec/)).toBeNull();
  });
});

describe('WaterQualityTrendChart: reference lines and axis', () => {
  it('does not draw a second "Target" line or legend entry when the target equals the PNSDW limit', () => {
    render(turbidity({ targetLimit: 5, targetLabel: 'Target 5.0 NTU' }));
    expect(screen.getAllByText('PNSDW 5.0 NTU').length).toBeGreaterThan(0);
    expect(screen.queryByText('Target 5.0 NTU')).toBeNull();
  });

  it('still shows a genuinely stricter target', () => {
    render(turbidity({ targetLimit: 1, targetLabel: 'Target 1.0 NTU' }));
    expect(screen.getAllByText('Target 1.0 NTU').length).toBeGreaterThan(0);
  });

  it('uses round tick labels on the TDS axis (0, 200 ... 800), not 175/350/525', () => {
    render(
      <WaterQualityTrendChart
        title="Daily TDS Trend (ppm)"
        unit="ppm"
        decimals={0}
        mode="dual"
        points={[pt('2026-12-10', 400, 400)]}
        pnsdwLimit={600}
        pnsdwLabel="PNSDW 600 ppm"
      />,
    );
    const svg = screen.getByRole('img', { name: /Daily TDS Trend/ });
    const ticks = within(svg).getAllByText(/^\d+$/).map((n) => n.textContent);
    expect(ticks).toEqual(['0', '200', '400', '600', '800']);
  });

  it('keeps round ticks for NTU too, with the limit on or below the top tick', () => {
    render(turbidity());
    const svg = screen.getByRole('img', { name: /Daily Turbidity Trend/ });
    const ticks = within(svg).getAllByText(/^\d+(\.\d)?$/).map((n) => n.textContent);
    expect(ticks).toEqual(['0', '5', '10', '15', '20']);
  });

  it('labels the day axis as "8 Dec" to match the readout strip, not "12-08"', () => {
    render(turbidity());
    const svg = screen.getByRole('img', { name: /Daily Turbidity Trend/ });
    expect(within(svg).getAllByText('3 Dec').length).toBeGreaterThan(0);
    expect(within(svg).queryByText('12-08')).toBeNull();
  });
});

describe('WaterQualityTrendChart: sparse data', () => {
  it('explains why a one-day chart has no trend line', () => {
    render(
      <WaterQualityTrendChart
        title="Daily TDS Trend (ppm)"
        unit="ppm"
        mode="dual"
        points={[pt('2026-12-10', 400, 400)]}
        pnsdwLimit={600}
      />,
    );
    expect(screen.getByText(/Only 1 day logged so far/)).toBeInTheDocument();
  });

  it('does not show that note once there are two days', () => {
    render(turbidity());
    expect(screen.queryByText(/Only 1 day logged/)).toBeNull();
  });
});
