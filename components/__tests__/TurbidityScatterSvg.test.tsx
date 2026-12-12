import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import TurbidityScatterSvg from '../pavia-plant/charts/TurbidityScatterSvg';

const pts = Array.from({ length: 12 }, (_, i) => ({ date: `2026-0${(i % 9) + 1}-1${i % 9}`, month: `2026-0${(i % 9) + 1}`, turbidityNtu: i * 5 + 3, value: 10 + i }));

describe('TurbidityScatterSvg', () => {
  it('draws one dot per day, the trend line and the reference line', () => {
    const { container } = render(
      <TurbidityScatterSvg points={pts} trend={{ slope: 0.2, intercept: 10, r2: 0.9 }} xLabel="x" yLabel="y" refLine={{ value: 15, label: 'Min 15%' }} formatY={(n) => String(n)} ariaLabel="t" />,
    );
    expect(container.querySelectorAll('circle')).toHaveLength(12);
    expect(container.querySelector('.pc-scatter-trend')).toBeTruthy();
    expect(container.querySelector('.pc-scatter-ref')).toBeTruthy();
  });

  it('omits the trend line when none is given', () => {
    const { container } = render(<TurbidityScatterSvg points={pts} trend={null} xLabel="x" yLabel="y" formatY={(n) => String(n)} ariaLabel="t" />);
    expect(container.querySelector('.pc-scatter-trend')).toBeNull();
  });
});
