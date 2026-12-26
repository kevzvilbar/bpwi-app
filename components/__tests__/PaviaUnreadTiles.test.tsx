import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import PaviaIntakeDistributionKpis from '@/components/pavia-plant/PaviaIntakeDistributionKpis';

describe('Pavia tiles with no meter readings', () => {
  afterEach(() => cleanup());

  it('says "Not read yet" instead of zero volumes', () => {
    const totals = {
      daysWithMeters: 0, distributionM3: 0, intakeRawM3: 0, belcyCommercialM3: 0, belcyCommercialDaysCount: 0,
      freeWaterM3: 0, totalDeliveredM3: 0, recoveryPct: null, distributionRecoveryPct: null,
    } as never;
    const { container } = render(<PaviaIntakeDistributionKpis totals={totals} distSeries={[]} intakeSeries={[]} />);
    expect([...container.querySelectorAll('.stat-value')].map((el) => el.textContent)).toEqual(['Not read yet', 'Not read yet']);
    expect(screen.getByText('No meter readings in this period')).toBeInTheDocument();
    expect(container.textContent).not.toContain('0 m³');
  });
});
