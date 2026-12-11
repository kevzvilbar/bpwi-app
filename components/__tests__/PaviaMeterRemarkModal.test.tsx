import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import PaviaMeterRemarkModal from '@/components/pavia-plant/PaviaMeterRemarkModal';
import type { PaviaMeterRemarkRow } from '@/lib/pavia-meter-remarks';

const OPEN_REMARK: PaviaMeterRemarkRow = {
  id: 'rem-1',
  organization_id: 'org-1',
  meter_key: 'distribution_m3',
  remark_date: '2026-12-10',
  status: 'stuck',
  note: 'Verified stuck register',
  confirmed_by: 'u-head',
  confirmed_at: '2026-12-10T09:00:00Z',
  resolved_at: null,
  resolved_by: null,
  resolved_via: null,
  resolved_activity_id: null,
  resolved_reading_id: null,
  resolution_note: null,
  created_at: '2026-12-10T09:00:00Z',
  updated_at: '2026-12-10T09:00:00Z',
};

describe('PaviaMeterRemarkModal', () => {
  it('confirms an automatic flag with chosen status and note', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <PaviaMeterRemarkModal
        target={{
          mode: 'confirm_flag',
          date: '2026-12-10',
          flag: {
            meter: 'distribution_m3',
            kind: 'stuck',
            detail: 'Distribution did not move while Pre-MMF recorded 600 m³.',
          },
        }}
        canLogRepair={true}
        saving={false}
        errorMsg=""
        onClose={vi.fn()}
        onSave={onSave}
        onResolve={vi.fn()}
        onLogRepair={vi.fn()}
      />,
    );

    expect(screen.getByText(/Confirm Meter Remark/i)).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Damaged/i }));
    await user.type(screen.getByLabelText(/Head \/ Admin Note/i), 'Cracked register glass');
    await user.click(screen.getByRole('button', { name: 'Confirm Remark' }));

    expect(onSave).toHaveBeenCalledWith({
      meterKey: 'distribution_m3',
      remarkDate: '2026-12-10',
      status: 'damaged',
      note: 'Cracked register glass',
      existingOpenId: null,
    });
  });

  it('offers manual resolve and direct Log Plant Meter Repair action when inspecting an open Stuck remark', async () => {
    const user = userEvent.setup();
    const onResolve = vi.fn();
    const onLogRepair = vi.fn();
    render(
      <PaviaMeterRemarkModal
        target={{ mode: 'inspect', remark: OPEN_REMARK }}
        canLogRepair={true}
        saving={false}
        errorMsg=""
        onClose={vi.fn()}
        onSave={vi.fn()}
        onResolve={onResolve}
        onLogRepair={onLogRepair}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Log Plant Meter Repair/i }));
    expect(onLogRepair).toHaveBeenCalledWith('distribution_m3');

    await user.type(screen.getByLabelText(/Resolution note/i), 'Confirmed reading resumed');
    await user.click(screen.getByRole('button', { name: 'Mark Remark Resolved' }));
    expect(onResolve).toHaveBeenCalledWith('rem-1', 'Confirmed reading resumed');
  });
});
