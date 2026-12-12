import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';
import PaviaProductionCharts from '@/components/pavia-plant/charts/PaviaProductionCharts';
import type { PaviaDayMetrics } from '@/lib/pavia-plant-ops';

// jsdom has no <dialog> modal support; emulate just enough for open/close behaviour.
beforeAll(() => {
  const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  proto.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

function day(date: string, over: Partial<PaviaDayMetrics>): PaviaDayMetrics {
  return {
    date,
    intakeRawM3: null,
    totalDeliveredM3: null,
    backwashM3: 0,
    powerKwh: null,
    powerCostPhp: null,
    gensetDieselCostPhp: 0,
    totalChemCostPhp: 0,
    newBagFilterCostPhp: 0,
    ...over,
  } as PaviaDayMetrics;
}

const DAYS: PaviaDayMetrics[] = [
  day('2026-12-08', { intakeRawM3: 1000, totalDeliveredM3: 900, backwashM3: 40, powerKwh: 500, powerCostPhp: 4000, totalChemCostPhp: 900 }),
  day('2026-12-09', { intakeRawM3: 1200, totalDeliveredM3: 1100, backwashM3: 0, powerKwh: 620, powerCostPhp: 5000, gensetDieselCostPhp: 300 }),
  day('2026-12-10', { intakeRawM3: null, totalDeliveredM3: null, backwashM3: 25, powerKwh: null }),
];

function openCard(title: RegExp) {
  return userEvent.click(screen.getByRole('button', { name: new RegExp(`^Expand ${title.source}`, 'i') }));
}

describe('PaviaProductionCharts', () => {
  it('renders all three cards for cost managers, with headline figures', () => {
    render(<PaviaProductionCharts days={DAYS} canManageCosts />);
    expect(screen.getByRole('region', { name: /Daily Water Production/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Daily Power Consumption/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Daily Cost Breakdown/ })).toBeInTheDocument();
    expect(screen.getByText('2,000 m³')).toBeInTheDocument(); // delivered 900 + 1100
    expect(screen.getByText('560 kWh')).toBeInTheDocument(); // average of the two days with power
  });

  it('never renders or builds any ₱ cost chart for users who cannot manage costs', () => {
    const { container } = render(<PaviaProductionCharts days={DAYS} canManageCosts={false} />);
    expect(screen.queryByRole('region', { name: /Cost Breakdown/ })).not.toBeInTheDocument();
    expect(container.textContent).not.toContain('₱');
    expect(screen.queryByRole('button', { name: /Expand Daily Cost/ })).not.toBeInTheDocument();
  });

  it('opens a detail dialog with per-series stats, flags days with no data and closes again', async () => {
    render(<PaviaProductionCharts days={DAYS} canManageCosts />);
    await openCard(/Daily Water Production/);
    const dialog = await screen.findByRole('dialog', { name: /Daily Water Production/ });
    expect(within(dialog).getByText('2,200 m³')).toBeInTheDocument(); // intake total 1000 + 1200
    expect(within(dialog).getByText('2,000 m³')).toBeInTheDocument(); // delivered total 900 + 1100
    expect(within(dialog).getAllByText('1 day with no data')).toHaveLength(2); // intake + delivered are null on 12-10
    expect(within(dialog).getByRole('button', { name: 'Download CSV' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('switches to a table view with a total column for the stacked cost chart', async () => {
    render(<PaviaProductionCharts days={DAYS} canManageCosts />);
    await openCard(/Daily Cost Breakdown/);
    const dialog = await screen.findByRole('dialog', { name: /Daily Cost Breakdown/ });
    await userEvent.click(within(dialog).getByRole('button', { name: /Table/ }));
    const table = within(dialog).getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Total' })).toBeInTheDocument();
    // newest first; the 12-10 day has no cost data and must show dashes, not zeros
    const rows = within(table).getAllByRole('row');
    expect(within(rows[1]).getByText('Dec 10')).toBeInTheDocument();
    expect(within(rows[1]).getAllByText('—').length).toBeGreaterThanOrEqual(4);
    expect(within(rows[3]).getByText('Dec 8')).toBeInTheDocument();
    expect(within(rows[3]).getByText('₱4,900.00')).toBeInTheDocument(); // 4000 power + 900 chem
  });

  it('lets series be toggled but always keeps one visible', async () => {
    render(<PaviaProductionCharts days={DAYS} canManageCosts />);
    const card = screen.getByRole('region', { name: /Daily Water Production/ });
    const intake = within(card).getByRole('button', { name: 'Intake Raw' });
    const delivered = within(card).getByRole('button', { name: 'Delivered' });
    const backwash = within(card).getByRole('button', { name: 'Backwash' });
    await userEvent.click(intake);
    await userEvent.click(delivered);
    expect(intake).toHaveAttribute('aria-pressed', 'false');
    expect(delivered).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(backwash); // last visible one: ignored
    expect(backwash).toHaveAttribute('aria-pressed', 'true');
  });

  it('announces the focused day with arrow keys for keyboard and screen-reader users', () => {
    render(<PaviaProductionCharts days={DAYS} canManageCosts />);
    const card = screen.getByRole('region', { name: /Daily Power Consumption/ });
    const chart = within(card).getByRole('group', { name: /Daily Power Consumption \(kWh\) chart/ });
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(card.querySelector('[aria-live="polite"]')?.textContent).toContain('no data'); // 12-10 has no power reading
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(card.querySelector('[aria-live="polite"]')?.textContent).toContain('620 kWh');
    fireEvent.keyDown(chart, { key: 'Escape' });
    expect(card.querySelector('[aria-live="polite"]')?.textContent).toBe('');
  });
});
