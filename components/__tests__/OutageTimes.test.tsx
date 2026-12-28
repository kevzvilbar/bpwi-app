import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import OutageTimes from '@/components/print/OutageTimes';
import type { DailyActivityRow } from '@/lib/activity-types';

vi.mock('@/lib/browser/outage-report', () => ({ lookUpOutage: async () => ({ state: 'ongoing' }) }));

describe('OutageTimes', () => {
  it('shows an open shutdown as ongoing and never as completed', async () => {
    const activity = {
      id: 'a1', created_at: '2026-12-28T00:25:00Z', completed_at: '2026-12-27T14:20:00Z',
      details: { outageEvent: 'shutdown' },
    } as unknown as DailyActivityRow;
    const { container } = render(<OutageTimes activity={activity} />);
    expect(await screen.findByText('Ongoing shutdown')).toBeTruthy();
    expect(container.textContent).toContain('Not yet (ongoing)');
    expect(container.textContent).not.toContain('Completed');
  });
});
