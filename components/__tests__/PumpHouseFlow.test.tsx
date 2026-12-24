import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PumpHouseReadings } from '@/components/activity-fields/PumpHouseReadings';
import { INITIAL_PUMP_HOUSE_READINGS } from '@/lib/pump-house-readings';
import type { ActivityDetailFieldsState } from '@/lib/activity-logger-details';

const fields = (extra = {}) =>
  ({ ...INITIAL_PUMP_HOUSE_READINGS, flowLps: '', totalizerReading: '', pressurePsi: '', ...extra }) as unknown as ActivityDetailFieldsState;

describe('PumpHouseReadings flow measurement', () => {
  it.each(['Pavia Plant', 'Wakeboard Plant'])('is hidden for %s and drops a figure typed for another site', (site) => {
    const patch = vi.fn();
    render(<PumpHouseReadings siteOrWell={site} fields={fields({ fillSecondsPer100L: '12.5' })} patch={patch} />);
    expect(screen.queryByText('Flow measurement')).toBeNull();
    expect(patch).toHaveBeenCalledWith({ fillSecondsPer100L: '', flowLps: '' });
  });

  it('stays on other sites and on a saved plant log that already has a figure', () => {
    const patch = vi.fn();
    const { unmount } = render(<PumpHouseReadings siteOrWell="Well 1" fields={fields()} patch={patch} />);
    expect(screen.getByText('Flow measurement')).toBeTruthy();
    unmount();
    render(<PumpHouseReadings siteOrWell="Pavia Plant" editingId="a1" fields={fields({ fillSecondsPer100L: '12.5' })} patch={patch} />);
    expect(screen.getByText('Flow measurement')).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
  });
});
