import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import MonitorAlertBar from '@/components/activities/MonitorAlertBar';

describe('MonitorAlertBar load failures', () => {
  it('raises a non-dismissible alert when data failed to load', () => {
    render(
      <MonitorAlertBar
        isAdmin={false}
        showSetupHealth={false}
        schemaWarning=""
        loadWarning="Could not load: facility outage status."
        showPaviaDue={false}
        canLogPavia={false}
        today="2026-12-24"
        onDismissPavia={vi.fn()}
        facilityStatuses={[]}
        myFlagged={[]}
        firstFlaggedReviewer={null}
        onFixFlagged={vi.fn()}
        revisedToReview={[]}
        currentDate="2026-12-24"
        onShowFlagged={vi.fn()}
        onShowRevised={vi.fn()}
        stillDownJobOrders={[]}
        onOpenJobOrders={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert').textContent).toContain('facility outage status');
    expect(screen.queryByRole('button', { name: 'Dismiss alert' })).toBeNull();
  });
});
