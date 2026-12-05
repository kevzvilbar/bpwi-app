import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BulkAccomplishmentPrintModal from '@/components/reports/BulkAccomplishmentPrintModal';
import type { AccomplishmentReportRow } from '@/lib/accomplishment-form';

const eqCalls: Array<{ col: string; val: unknown }> = [];
let mockRows: AccomplishmentReportRow[] = [];

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      if (table !== 'accomplishment_reports') {
        throw new Error(`Unexpected table: ${table}`);
      }
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          eqCalls.push({ col, val });
          return chain;
        },
        gte: () => chain,
        lte: () => chain,
        order: () => chain,
        limit: async () => ({ data: mockRows, error: null }),
      };
      return chain;
    },
  }),
}));

const BASE_CHECKED: AccomplishmentReportRow = {
  id: 'rep-1',
  organization_id: 'org-1',
  report_date: '2026-12-03',
  shift_type_id: null,
  operator_id: 'op-1',
  submitted_by: 'u-op1',
  assigned_head_id: 'h-1',
  prepared_by_name: 'Exo John Rogador',
  prepared_by_title: 'Plant Operator',
  checked_by_name: 'Kevin Vilbar',
  checked_by_title: 'Operations Head',
  status: 'checked',
  entries: [
    {
      id: 'e-1',
      source_activity_id: 'act-1',
      column_id: 'ps_mon',
      others_specify: '',
      location_project: 'PL',
      location_ph: '',
      location_blk: '',
      location_lot: '',
      time_started: '8:00 AM',
      time_finished: '9:00 AM',
      remarks: 'Pavia Plant Pump & Booster Station',
    },
  ],
  summary_notes: null,
  head_remarks: null,
  submitted_at: '2026-12-03T10:00:00Z',
  checked_by: 'h-1',
  checked_at: '2026-12-03T11:00:00Z',
  is_sample: false,
  sample_expires_at: null,
  created_at: '2026-12-03T10:00:00Z',
  updated_at: '2026-12-03T11:00:00Z',
};

const OPERATORS = [
  { id: 'op-1', full_name: 'Exo John Rogador', position: 'Plant Operator' },
  { id: 'op-2', full_name: 'Juan Dela Cruz', position: 'Technician' },
];

const HEAD_MAP = new Map([
  ['h-1', { full_name: 'Kevin Vilbar', job_title: 'Operations Head' }],
]);

describe('BulkAccomplishmentPrintModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eqCalls.length = 0;
    mockRows = [
      BASE_CHECKED,
      {
        ...BASE_CHECKED,
        id: 'rep-2',
        report_date: '2026-12-04',
        operator_id: 'op-2',
        submitted_by: 'u-op2',
        prepared_by_name: 'Juan Dela Cruz',
      },
    ];
  });

  it('queries only status=checked and is_sample=false, auto-selects rows, and renders one bulk page per selected sheet', async () => {
    const { container } = render(
      <BulkAccomplishmentPrintModal
        open={true}
        onClose={vi.fn()}
        orgId="org-1"
        userId="h-1"
        today="2026-12-06"
        canVerify={true}
        initialScope="org"
        operators={OPERATORS}
        headById={HEAD_MAP}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('2 of 2 checked reports selected')).toBeInTheDocument();
    });

    expect(eqCalls).toContainEqual({ col: 'organization_id', val: 'org-1' });
    expect(eqCalls).toContainEqual({ col: 'status', val: 'checked' });
    expect(eqCalls).toContainEqual({ col: 'is_sample', val: false });
    expect(container.querySelectorAll('.bpems-bulk-page')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Print / Save PDF (2)' })).toBeEnabled();
  });

  it('updates preview pages and button state when toggling report checkboxes or clearing selection', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <BulkAccomplishmentPrintModal
        open={true}
        onClose={vi.fn()}
        orgId="org-1"
        userId="h-1"
        today="2026-12-06"
        canVerify={true}
        initialScope="org"
        operators={OPERATORS}
        headById={HEAD_MAP}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('2 of 2 checked reports selected')).toBeInTheDocument();
    });

    const checkboxes = screen.getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    await user.click(checkboxes[0]);

    expect(screen.getByText('1 of 2 checked reports selected')).toBeInTheDocument();
    expect(container.querySelectorAll('.bpems-bulk-page')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Print / Save PDF (1)' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('No reports selected for printing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print / Save PDF (0)' })).toBeDisabled();
  });

  it('triggers window.print with sanitized batch PDF title and sheet print mode', async () => {
    const user = userEvent.setup();
    let titleAtPrint = '';
    let printModeAtPrint: string | null = null;
    const printMock = vi.fn(() => {
      titleAtPrint = document.title;
      printModeAtPrint = document.body.getAttribute('data-print-mode');
    });
    vi.stubGlobal('print', printMock);

    render(
      <BulkAccomplishmentPrintModal
        open={true}
        onClose={vi.fn()}
        orgId="org-1"
        userId="h-1"
        today="2026-12-06"
        canVerify={true}
        initialScope="org"
        operators={OPERATORS}
        headById={HEAD_MAP}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Print / Save PDF (2)' })).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: 'Print / Save PDF (2)' }));
    expect(printMock).toHaveBeenCalledTimes(1);
    expect(titleAtPrint).toBe('BPEMS-F-002_Checked_Batch_2026-12-01_to_2026-12-06_2_reports');
    expect(printModeAtPrint).toBe('sheet');
  });
});
