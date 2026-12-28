import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import OutageHistory from '@/components/reports/OutageHistory';
import type { AreaReportSection } from '@/lib/area-report';

describe('OutageHistory', () => {
  it('lists a shutdown carried over from before the period even with no events in it', () => {
    const sec = {
      label: 'PRR',
      current: { outages: { events: [], stillDown: [{ site: 'PRR Well 1', at: Date.parse('2026-11-30T22:40:00+08:00') }] } },
    } as unknown as AreaReportSection;
    render(<OutageHistory sec={sec} />);
    expect(screen.getByText('PRR Well 1').closest('p')).toHaveTextContent(/30 Nov.*10:40 PM\. Not restored/);
    expect(screen.queryByRole('table')).toBeNull();
  });
});
