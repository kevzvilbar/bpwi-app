import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import PaviaTurbidityCharts from '../pavia-plant/charts/PaviaTurbidityCharts';

const load = vi.fn();
vi.mock('@/lib/pavia-analysis-api', () => ({ loadPaviaAnalysisInputs: (...a: unknown[]) => load(...a) }));

const empty = { readings: [], priorReading: null, nextReading: null, activities: [], error: '' };

describe('PaviaTurbidityCharts', () => {
  beforeEach(() => {
    load.mockReset();
    load.mockResolvedValue(empty);
  });

  it('defaults to a rolling 12 months range ending today', async () => {
    render(<PaviaTurbidityCharts today="2026-12-12" />);
    await waitFor(() => expect(load).toHaveBeenCalledWith('2025-12-13', '2026-12-12'));
    expect((screen.getByLabelText('Turbidity chart period') as HTMLSelectElement).value).toBe('12');
    expect(await screen.findAllByText(/No days have both values/)).toHaveLength(2);
  });

  it('reloads for a shorter period and a custom range', async () => {
    render(<PaviaTurbidityCharts today="2026-12-12" />);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText('Turbidity chart period'), { target: { value: '3' } });
    await waitFor(() => expect(load).toHaveBeenLastCalledWith('2026-09-13', '2026-12-12'));
    fireEvent.change(screen.getByLabelText('Turbidity chart period'), { target: { value: 'custom' } });
    fireEvent.change(screen.getByLabelText('Turbidity chart from date'), { target: { value: '2026-01-01' } });
    await waitFor(() => expect(load).toHaveBeenLastCalledWith('2026-01-01', '2026-12-12'));
  });

  it('shows a load problem instead of crashing', async () => {
    load.mockResolvedValue({ ...empty, error: 'boom' });
    render(<PaviaTurbidityCharts today="2026-12-12" />);
    expect((await screen.findByRole('alert')).textContent).toContain('boom');
  });
});
