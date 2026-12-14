import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PaviaMeterJoModal from '@/components/pavia-plant/PaviaMeterJoModal';
import PaviaMeterRemarkStrip from '@/components/pavia-plant/PaviaMeterRemarkStrip';
import type { JobOrderRow } from '@/lib/activity-types';
import type { PaviaMeterRemarkRow } from '@/lib/pavia-meter-remarks';

const createJobOrderRowMock = vi.fn();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({}),
}));

vi.mock('@/lib/field-ops-api', () => ({
  createJobOrderRow: (...args: unknown[]) => createJobOrderRowMock(...args),
}));

const damagedRemark: PaviaMeterRemarkRow = {
  id: 'rem-dist',
  organization_id: 'org-1',
  meter_key: 'distribution_m3',
  remark_date: '2026-12-03',
  status: 'damaged',
  note: 'Waiting for meter replacement request',
  confirmed_by: 'u-admin',
  confirmed_at: '2026-12-03T01:00:00Z',
  resolved_at: null,
  resolved_on: null,
  resolved_by: null,
  resolved_via: null,
  resolution_note: null,
  resolved_activity_id: null,
  resolved_reading_id: null,
  created_at: '2026-12-03T01:00:00Z',
  updated_at: '2026-12-03T01:00:00Z',
};

const readingErrorRemark: PaviaMeterRemarkRow = {
  ...damagedRemark,
  id: 'rem-err',
  meter_key: 'intake_m3',
  status: 'reading_error',
};

const openJo: JobOrderRow = {
  id: 'jo-dist-1',
  organization_id: 'org-1',
  jo_number: 'JO-202612-004',
  title: 'Meter Repair: Distribution (Damaged)',
  activity_type: 'plant_meter_repair',
  priority: 'high',
  area_code_id: 'area-pl',
  site_or_well: 'Pavia Plant',
  block_lot: null,
  account_number: null,
  account_name: null,
  contact_number: null,
  description: 'Waiting for meter replacement request\n[Meter: distribution_m3]',
  assigned_operator_ids: ['op-1'],
  status: 'submitted',
  deadline: null,
  estimated_hours: 24,
  completed_at: '2026-12-14T10:00:00Z',
  tat_justification: null,
  source_activity_id: null,
  created_by: 'u-admin',
  is_sample: false,
  sample_expires_at: null,
  created_at: '2026-12-14T08:00:00Z',
  updated_at: '2026-12-14T10:00:00Z',
};

describe('Pavia meter remark opt-in JO creation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('shows + Create JO only for Head/Admin on repairable remarks without an open JO, then replaces it with active JO link', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();

    const { rerender } = render(
      <PaviaMeterRemarkStrip
        remarks={[damagedRemark, readingErrorRemark]}
        canConfirmRemarks={false}
        canLogRepair={true}
        onCreateJobOrder={onCreate}
      />,
    );
    expect(screen.queryByRole('button', { name: /Create JO/i })).not.toBeInTheDocument();

    rerender(
      <PaviaMeterRemarkStrip
        remarks={[damagedRemark, readingErrorRemark]}
        canConfirmRemarks={true}
        canLogRepair={true}
        onCreateJobOrder={onCreate}
      />,
    );
    const createBtns = screen.getAllByRole('button', { name: /Create JO/i });
    expect(createBtns).toHaveLength(1);
    await user.click(createBtns[0]);
    expect(onCreate).toHaveBeenCalledWith(damagedRemark);

    rerender(
      <PaviaMeterRemarkStrip
        remarks={[damagedRemark]}
        canConfirmRemarks={true}
        canLogRepair={true}
        openJoByMeter={new Map([['distribution_m3', openJo]])}
        onCreateJobOrder={onCreate}
      />,
    );
    expect(screen.queryByRole('button', { name: /Create JO/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View JO-202612-004/i })).toHaveTextContent('JO-202612-004 · For Verification');
  });

  it('prefills and creates a plant_meter_repair Job Order with [Meter: <key>] tag and optional manual JO #', async () => {
    const user = userEvent.setup();
    createJobOrderRowMock.mockResolvedValue({ data: openJo, error: null });
    const onCreated = vi.fn();
    const onClose = vi.fn();

    render(
      <PaviaMeterJoModal
        remark={damagedRemark}
        orgId="org-1"
        userId="u-admin"
        operators={[{ id: 'op-1', full_name: 'Jose Marie Alipala Jr' }]}
        areas={[{ id: 'area-pl', code: 'PL', name: 'Pavia Plant' }]}
        onClose={onClose}
        onCreated={onCreated}
      />,
    );

    expect(screen.getByLabelText('Job Title *')).toHaveValue('Meter Repair: Distribution (Damaged)');
    await user.type(screen.getByLabelText('JO Number (optional)'), 'JO-MTR-99');
    await user.click(screen.getByRole('button', { name: '+ Jose Marie Alipala Jr' }));
    await user.click(screen.getByRole('button', { name: 'Dispatch JO' }));

    await waitFor(() => expect(createJobOrderRowMock).toHaveBeenCalledTimes(1));
    const [, body] = createJobOrderRowMock.mock.calls[0];
    expect(body.jo_number).toBe('JO-MTR-99');
    expect(body.activity_type).toBe('plant_meter_repair');
    expect(body.priority).toBe('high');
    expect(body.area_code_id).toBe('area-pl');
    expect(body.site_or_well).toBe('Pavia Plant');
    expect(body.assigned_operator_ids).toEqual(['op-1']);
    expect(body.description).toContain('[Meter: distribution_m3]');
    expect(onCreated).toHaveBeenCalledWith(openJo);
    expect(onClose).toHaveBeenCalled();
  });
});
