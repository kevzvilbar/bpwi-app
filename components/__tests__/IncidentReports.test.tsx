import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import IncidentReportPrintSheet from '@/components/incidents/IncidentReportPrintSheet';
import IncidentReportsHub from '@/components/incidents/IncidentReportsHub';
import type { IncidentReportRow } from '@/lib/incident-reports';

const apiMocks = vi.hoisted(() => ({
  saveIncidentReport: vi.fn(),
  deleteIncidentReport: vi.fn(),
  noteIncidentReport: vi.fn(),
  returnIncidentReport: vi.fn(),
  uploadIncidentPhoto: vi.fn(),
  removeIncidentPhotos: vi.fn(),
}));

vi.mock('@/lib/incident-reports-api', () => apiMocks);

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: vi.fn(() => ({})),
}));

vi.mock('@/components/SignaturePadModal', () => ({
  USER_SIGNATURE_UPDATED_EVENT: 'bpwi:user-signature-updated',
  default: ({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: (sig: string) => void }) =>
    open ? (
      <div role="dialog" aria-label="Mock signature pad">
        <button type="button" onClick={() => onSaved('data:image/png;base64,MOCKSIG')}>
          Mock Save Sig
        </button>
        <button type="button" onClick={onClose}>
          Close Sig
        </button>
      </div>
    ) : null,
}));

const sampleReport: IncidentReportRow = {
  id: 'inc-101',
  organization_id: 'org-1',
  status: 'submitted',
  reported_by: 'user-op-1',
  reporter_operator_id: 'op-1',
  assigned_superior_id: 'user-head-1',
  involved_operator_ids: ['op-1'],
  involved_employees: 'Juan Dela Cruz',
  position: 'Plant Operator',
  division_dept: 'Plant Operations',
  immediate_superior: 'Engr. Maria Santos',
  site_or_well: 'Pavia Plant',
  location: 'Pavia Plant, ILOILO',
  incident_date: '2026-12-11',
  incident_time: '08:30',
  incident_details: 'Booster pump 2 tripped during peak morning distribution.',
  incident_causes: 'Voltage drop on main feeder.',
  immediate_action_plan: 'Switched to standby booster pump and stabilized pressure.',
  follow_up_recommendation: 'Inspect main feeder breaker during scheduled PM.',
  prepared_by_name: 'Juan Dela Cruz',
  prepared_signature_data: 'data:image/png;base64,PREPAREDSIG',
  submitted_at: '2026-12-11T01:00:00Z',
  noted_by: null,
  noted_at: null,
  noted_by_name: null,
  noted_signature_data: null,
  return_note: null,
  photo_urls: ['/api/activities/photo?path=org-1/2026-12-11/incident-1.jpg'],
  photo_storage_paths: ['org-1/2026-12-11/incident-1.jpg'],
  created_at: '2026-12-11T01:00:00Z',
  updated_at: '2026-12-11T01:00:00Z',
};

const baseHubProps = {
  orgId: 'org-1',
  userId: 'user-op-1',
  userName: 'Juan Dela Cruz',
  userRole: 'operator',
  operatorId: 'op-1',
  today: '2026-12-11',
  initialSignatureData: 'data:image/png;base64,SAVEDSIG',
  initialReports: [sampleReport],
  operators: [
    {
      id: 'op-1',
      full_name: 'Juan Dela Cruz',
      position: 'Plant Operator',
      default_station: 'Plant Operations',
      department_head_id: 'user-head-1',
    },
  ],
  heads: [{ id: 'user-head-1', full_name: 'Engr. Maria Santos', role: 'manager' }],
  sites: ['Pavia Plant', 'BAR Well 1'],
};

describe('IncidentReportPrintSheet (verbatim BPHRD-F-0043)', () => {
  it('renders all verbatim BPHRD-F-0043 headings, form code, signatures, and optional Page 2 photo annex', () => {
    const notedReport: IncidentReportRow = {
      ...sampleReport,
      status: 'noted',
      noted_by: 'user-head-1',
      noted_by_name: 'Engr. Maria Santos',
      noted_at: '2026-12-11T02:15:00Z',
      noted_signature_data: 'data:image/png;base64,NOTEDSIG',
    };

    render(<IncidentReportPrintSheet report={notedReport} includePhotos={true} />);

    expect(screen.getByText('INCIDENT REPORT FORM')).toBeInTheDocument();
    expect(screen.getByText('NAME OF INVOLVED EMPLOYEES:')).toBeInTheDocument();
    expect(screen.getByText('POSITION:')).toBeInTheDocument();
    expect(screen.getByText('DIV. / DEPT:')).toBeInTheDocument();
    expect(screen.getByText('IMMEDIATE SUPERIOR:')).toBeInTheDocument();
    expect(screen.getByText('DESCRIPTION OF INCIDENT:')).toBeInTheDocument();
    expect(screen.getByText('LOCATION:')).toBeInTheDocument();
    expect(screen.getByText('DATE:')).toBeInTheDocument();
    expect(screen.getByText('TIME:')).toBeInTheDocument();
    expect(screen.getByText(/INCIDENT DETAILS:/)).toBeInTheDocument();
    expect(screen.getByText(/INCIDENT CAUSES:/)).toBeInTheDocument();
    expect(screen.getByText(/IMMEDIATE ACTION PLAN:/)).toBeInTheDocument();
    expect(screen.getByText(/FOLLOW UP RECOMMENDATION:/)).toBeInTheDocument();
    expect(screen.getAllByText('BPHRD-F-0043').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('PREPARED BY:')).toBeInTheDocument();
    expect(screen.getByText('NOTED BY:')).toBeInTheDocument();
    expect(screen.getAllByText('PRINT NAME & SIGNATURE')).toHaveLength(2);
    expect(screen.getByAltText('Juan Dela Cruz signature')).toHaveAttribute('src', 'data:image/png;base64,PREPAREDSIG');
    expect(screen.getByAltText('Engr. Maria Santos signature')).toHaveAttribute('src', 'data:image/png;base64,NOTEDSIG');
    expect(screen.getByText('INCIDENT PHOTO EVIDENCE')).toBeInTheDocument();
    expect(screen.getByAltText('Incident evidence photo 1')).toBeInTheDocument();
  });

  it('renders each narrative as one full-width block, not as short pre-split lines', () => {
    const paragraph = 'The unidentified individual cut the fence and carried the oxygen tank outside the plant. '.repeat(4).trim();
    const { container } = render(
      <IncidentReportPrintSheet report={{ ...sampleReport, incident_details: `${paragraph}\n\nSecond paragraph.` }} />,
    );
    const blocks = Array.from(container.querySelectorAll<HTMLElement>('.bphrd-ruled'));
    expect(blocks.map((b) => b.dataset.minLines)).toEqual(['5', '4', '4', '3']);
    const text = blocks[0].querySelector('.bphrd-ruled__text');
    expect(text?.textContent).toBe(`${paragraph}\n\nSecond paragraph.`);
    expect(blocks[3].querySelectorAll('.bphrd-ruled__rules i').length).toBeGreaterThanOrEqual(3);
    expect(container.querySelectorAll('.bphrd-ruled-line')).toHaveLength(0);
  });

  it('omits Page 2 photo annex when includePhotos is false', () => {
    render(<IncidentReportPrintSheet report={sampleReport} includePhotos={false} />);
    expect(screen.queryByText('INCIDENT PHOTO EVIDENCE')).not.toBeInTheDocument();
  });
});

describe('IncidentReportsHub workflows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates required fields and lets an operator file & submit a new incident report', async () => {
    const user = userEvent.setup();
    const createdRow: IncidentReportRow = {
      ...sampleReport,
      id: 'inc-new',
      incident_details: 'Raw water line flange seeped during morning startup.',
      incident_causes: 'Worn gasket.',
      immediate_action_plan: 'Tightened bolts and scheduled gasket swap.',
    };
    apiMocks.saveIncidentReport.mockResolvedValue({ data: createdRow, error: null });

    render(<IncidentReportsHub {...baseHubProps} initialReports={[]} />);

    await user.click(screen.getAllByRole('button', { name: /New Incident Report/i })[0]);
    const dialog = screen.getByRole('dialog');

    // Submit empty narrative fields -> inline validation error shown, API not called
    await user.click(within(dialog).getByRole('button', { name: /Submit Report/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/Describe how the incident happened/i);
    expect(apiMocks.saveIncidentReport).not.toHaveBeenCalled();

    // Fill required fields and submit
    await user.type(within(dialog).getByLabelText(/INCIDENT DETAILS/i), createdRow.incident_details);
    await user.type(within(dialog).getByLabelText(/INCIDENT CAUSES/i), createdRow.incident_causes);
    await user.type(within(dialog).getByLabelText(/IMMEDIATE ACTION PLAN/i), createdRow.immediate_action_plan);
    await user.click(within(dialog).getByRole('button', { name: /Submit Report/i }));

    expect(apiMocks.saveIncidentReport).toHaveBeenCalledTimes(1);
    expect(apiMocks.saveIncidentReport.mock.calls[0][1].status).toBe('submitted');
    expect(await screen.findByText('INCIDENT REPORT FORM')).toBeInTheDocument();
  });

  it('lets the reporter re-edit a Noted report; saving resubmits it back to Pending Note', async () => {
    const user = userEvent.setup();
    const notedRow: IncidentReportRow = {
      ...sampleReport,
      status: 'noted',
      noted_by: 'user-head-1',
      noted_by_name: 'Engr. Maria Santos',
      noted_at: '2026-12-11T03:00:00Z',
      noted_signature_data: 'data:image/png;base64,SAVEDSIG',
    };
    const resubmitted: IncidentReportRow = {
      ...sampleReport,
      status: 'submitted',
      noted_by: null,
      noted_by_name: null,
      noted_at: null,
      noted_signature_data: null,
    };
    apiMocks.saveIncidentReport.mockResolvedValue({ data: resubmitted, error: null });

    render(<IncidentReportsHub {...baseHubProps} initialReports={[notedRow]} />);

    await user.click(screen.getAllByRole('button', { name: /^Revise$/i })[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/already noted/i)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Save Draft/i })).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Save & Resubmit for Noting/i }));
    expect(apiMocks.saveIncidentReport).toHaveBeenCalledTimes(1);
    expect(apiMocks.saveIncidentReport.mock.calls[0][1]).toMatchObject({ id: 'inc-101', status: 'submitted' });
  });

  it('lets a Department Head open a submitted report and Note & Sign it', async () => {
    const user = userEvent.setup();
    const notedRow: IncidentReportRow = {
      ...sampleReport,
      status: 'noted',
      noted_by: 'user-head-1',
      noted_by_name: 'Engr. Maria Santos',
      noted_at: '2026-12-11T03:00:00Z',
      noted_signature_data: 'data:image/png;base64,SAVEDSIG',
    };
    apiMocks.noteIncidentReport.mockResolvedValue({ data: notedRow, error: null });

    render(
      <IncidentReportsHub
        {...baseHubProps}
        userId="user-head-1"
        userName="Engr. Maria Santos"
        userRole="manager"
        operatorId={null}
      />,
    );

    // Review Inbox tab is active for managers
    expect(screen.getByRole('tab', { name: /Review Inbox/i })).toHaveAttribute('aria-selected', 'true');

    // Open the submitted report
    await user.click(screen.getAllByRole('button', { name: /Review \/ Print/i })[0]);
    expect(await screen.findByText('INCIDENT REPORT FORM')).toBeInTheDocument();

    // Note & Sign
    await user.click(screen.getByRole('button', { name: /Note & Sign Report/i }));
    expect(apiMocks.noteIncidentReport).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'inc-101', notedByName: 'Engr. Maria Santos' },
    );
    expect(await screen.findByAltText('Engr. Maria Santos signature')).toBeInTheDocument();
  });

  it('lets a Department Head return a submitted report with a required revision note', async () => {
    const user = userEvent.setup();
    const returnedRow: IncidentReportRow = {
      ...sampleReport,
      status: 'returned',
      return_note: 'Specify exact feeder panel number.',
    };
    apiMocks.returnIncidentReport.mockResolvedValue({ data: returnedRow, error: null });

    render(
      <IncidentReportsHub
        {...baseHubProps}
        userId="user-head-1"
        userName="Engr. Maria Santos"
        userRole="manager"
        operatorId={null}
      />,
    );

    await user.click(screen.getAllByRole('button', { name: /Review \/ Print/i })[0]);
    await user.click(screen.getByRole('button', { name: /Return for Revision/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Return/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/short note explaining what needs to be revised/i);

    await user.type(screen.getByLabelText(/Return Note \(Required\)/i), 'Specify exact feeder panel number.');
    await user.click(screen.getByRole('button', { name: /Confirm Return/i }));

    expect(apiMocks.returnIncidentReport).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'inc-101', returnNote: 'Specify exact feeder panel number.' },
    );
  });
  it('lets a Department Head flag a Noted report for revision; it goes back to its creator', async () => {
    const user = userEvent.setup();
    const notedRow: IncidentReportRow = {
      ...sampleReport,
      status: 'noted',
      noted_by: 'user-head-1',
      noted_by_name: 'Engr. Maria Santos',
      noted_at: '2026-12-11T03:00:00Z',
      noted_signature_data: 'data:image/png;base64,SAVEDSIG',
    };
    apiMocks.returnIncidentReport.mockResolvedValue({
      data: { ...sampleReport, status: 'returned', return_note: 'Attach the feeder panel photo.' },
      error: null,
    });

    render(
      <IncidentReportsHub
        {...baseHubProps}
        userId="user-head-2"
        userName="Engr. Ana Reyes"
        userRole="manager"
        operatorId={null}
        initialReports={[notedRow]}
      />,
    );

    await user.click(screen.getByRole('button', { name: /^All$/ }));
    await user.click(screen.getAllByRole('button', { name: 'Juan Dela Cruz' })[0]);
    expect(screen.queryByRole('button', { name: /Note & Sign Report/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Flag for Revision/i }));
    await user.click(screen.getByRole('button', { name: /Confirm Flag/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/short note explaining what needs to be revised/i);
    await user.type(screen.getByLabelText(/Flag Note \(Required\)/i), 'Attach the feeder panel photo.');
    await user.click(screen.getByRole('button', { name: /Confirm Flag/i }));

    expect(apiMocks.returnIncidentReport).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'inc-101', returnNote: 'Attach the feeder panel photo.' },
    );
    expect(await screen.findByText(/flagged and sent back to its creator/i)).toBeInTheDocument();
  });

  it('does not let a head flag a Noted report they filed themselves', async () => {
    const user = userEvent.setup();
    const ownNoted: IncidentReportRow = { ...sampleReport, status: 'noted', reported_by: 'user-head-2', noted_by: 'user-head-1' };
    render(
      <IncidentReportsHub
        {...baseHubProps}
        userId="user-head-2"
        userName="Engr. Ana Reyes"
        userRole="manager"
        operatorId={null}
        initialReports={[ownNoted]}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^All$/ }));
    await user.click(screen.getAllByRole('button', { name: 'Juan Dela Cruz' })[0]);
    expect(screen.queryByRole('button', { name: /Flag for Revision/i })).not.toBeInTheDocument();
  });
});
