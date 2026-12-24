import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import PaviaUnusualReadings from '@/components/pavia-plant/PaviaUnusualReadings';
import { EMPTY_METER_STRINGS } from '@/components/pavia-plant/PaviaMeterInputsSection';
import type { PaviaDailyReadingRow } from '@/lib/pavia-plant-ops';

const readings = [1, 2, 3, 4, 5].map((d) => ({
  reading_date: `2026-12-0${d}`, intake_raw_m3: d * 100, meter_reset_flags: {},
})) as unknown as PaviaDailyReadingRow[];

const sources = (intake: string) => ({
  plantConfig: null, readings, customValues: {}, resetFlags: {}, locked: {},
  values: { ...EMPTY_METER_STRINGS, intake_raw_m3: intake },
});

describe('PaviaUnusualReadings', () => {
  it('stays hidden for a normal reading and asks for a reason on a jump', () => {
    const view = (intake: string) =>
      <PaviaUnusualReadings date="2026-12-06" sources={sources(intake)} notes="" setNotes={vi.fn()} />;
    const { container, rerender } = render(view('600'));
    expect(container.innerHTML).toBe('');
    rerender(view('6000'));
    expect(screen.getByRole('alert').textContent).toContain('5500 m³ per day, usually about 100');
    expect((screen.getByRole('textbox') as HTMLInputElement).required).toBe(true);
  });
});
