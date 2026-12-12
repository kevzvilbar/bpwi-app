import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import OrgChart from '@/components/OrgChart';
import type { OrgPositionRow } from '@/lib/org-chart';

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({}),
}));

function pos(overrides: Partial<OrgPositionRow> & { id: string; title: string; tier: OrgPositionRow['tier'] }): OrgPositionRow {
  return {
    organization_id: 'org-1',
    department_group: 'OPERATIONS',
    parent_position_id: null,
    secondary_parent_id: null,
    holder_user_id: null,
    holder_operator_id: null,
    fallback_name: null,
    shift_badge: null,
    color_theme: 'slate',
    is_vacant: false,
    is_active: true,
    sort_order: 10,
    ...overrides,
  };
}

const SAMPLE_POSITIONS: OrgPositionRow[] = [
  pos({ id: 'exec-1', tier: 'executive', department_group: 'MANAGING HEAD', title: 'Business Unit Head', fallback_name: 'Hernan Talavera', color_theme: 'navy', sort_order: 1 }),
  pos({ id: 'sup-1', tier: 'support', department_group: 'SUPPORT', title: 'HR Assist./GS/SO', fallback_name: 'Jonela Amoyan', parent_position_id: 'exec-1', sort_order: 2 }),
  pos({ id: 'sup-2', tier: 'support', department_group: 'SUPPORT', title: 'Proc/Warehouse Man', fallback_name: 'Marc Ghil Anasarias', parent_position_id: 'exec-1', sort_order: 3 }),
  pos({ id: 'sup-3', tier: 'support', department_group: 'SUPPORT', title: 'Data Analyst', fallback_name: 'Hanna Igon-Igon', parent_position_id: 'exec-1', sort_order: 4 }),

  pos({ id: 'h-ops', tier: 'head', department_group: 'WATER SUPPLY • PAVIA', title: 'Plant Operations Head', fallback_name: 'Kevin Vilbar', parent_position_id: 'exec-1', color_theme: 'blue', sort_order: 10 }),
  pos({ id: 's-ops-1', tier: 'staff', department_group: 'WATER SUPPLY • PAVIA', title: 'Water Supply Specialist', fallback_name: 'Jose Marie Alipala', parent_position_id: 'h-ops', shift_badge: 'Shifting', sort_order: 11 }),
  pos({ id: 's-ops-2', tier: 'staff', department_group: 'WATER SUPPLY • PAVIA', title: 'Water Supply Specialist / Meter Reader', fallback_name: 'Franz Justin Grajo', parent_position_id: 'h-ops', shift_badge: 'Shifting', color_theme: 'purple', sort_order: 12 }),

  pos({ id: 'h-tech', tier: 'head', department_group: 'TECHNICAL', title: 'Technical Head', fallback_name: 'Arnold Diaday Jr', parent_position_id: 'exec-1', color_theme: 'blue', sort_order: 20 }),
  pos({ id: 'lm-tech', tier: 'leadman', department_group: 'TECHNICAL', title: 'Technical Lead Man', fallback_name: 'Ghelson Viejo', parent_position_id: 'h-tech', shift_badge: '7AM–4PM', sort_order: 21 }),
  pos({ id: 's-tech-1', tier: 'staff', department_group: 'TECHNICAL MAINTENANCE', title: 'Tech Maintenance', fallback_name: 'Armandico Honoridez', parent_position_id: 'lm-tech', shift_badge: '7AM–4PM', sort_order: 22 }),
  pos({ id: 's-tech-2', tier: 'staff', department_group: 'TECHNICAL MAINTENANCE', title: 'Night Maintenance', fallback_name: 'Charel Culasino', parent_position_id: 'lm-tech', shift_badge: '10PM–7AM', color_theme: 'amber', sort_order: 23 }),

  pos({ id: 'h-proj', tier: 'head', department_group: 'PROJECT SPECIALISTS', title: 'Project Head', fallback_name: 'Andrea Faith Galon', parent_position_id: 'exec-1', color_theme: 'teal', sort_order: 30 }),
  pos({ id: 's-proj-1', tier: 'staff', department_group: 'PROJECT SPECIALISTS', title: 'Project Specialist', fallback_name: 'Leonardo Enano Jr.', parent_position_id: 'h-proj', shift_badge: '7AM–4PM', sort_order: 31 }),
  pos({ id: 's-proj-2', tier: 'staff', department_group: 'PROJECT SPECIALISTS', title: 'Project Specialist', fallback_name: 'Vincent Rocamora', parent_position_id: 'h-proj', shift_badge: '7AM–4PM', sort_order: 32 }),
];

describe('OrgChart UI', () => {
  it('renders full untruncated employee names, department headcounts, cross-role shift marker, and night shift styling', () => {
    const { container } = render(
      <OrgChart
        orgId="org-1"
        role="admin"
        canEdit={true}
        isAdmin={true}
        initialPositions={SAMPLE_POSITIONS}
        users={[]}
        operators={[]}
      />,
    );

    // Full names render cleanly in the desktop canvas
    expect(screen.getAllByText('Armandico Honoridez').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Leonardo Enano Jr.').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Vincent Rocamora').length).toBeGreaterThanOrEqual(1);

    // Total active positions stat appears in unboxed header legend
    expect(screen.getAllByText('14 positions').length).toBeGreaterThanOrEqual(1);

    // Cross-department purple staff under blue head gets subtle cross-role shift indicator instead of loud box outline
    expect(container.querySelector('.org-shift--cross')?.textContent).toBe('Shifting');

    // Night shift row keeps semantic night-card treatment
    expect(container.querySelector('.org-card--night')?.textContent).toContain('Charel Culasino');
    expect(container.querySelector('.org-card--night')?.textContent).toContain('10PM–7AM');

    // Leadman renders as centered bridge card
    expect(container.querySelector('.org-card--bridge')?.textContent).toContain('Ghelson Viejo');
  });

  it('filters and highlights matching nodes cleanly via the quick-search input', () => {
    const { container } = render(
      <OrgChart
        orgId="org-1"
        role="manager"
        canEdit={true}
        isAdmin={false}
        initialPositions={SAMPLE_POSITIONS}
        users={[]}
        operators={[]}
      />,
    );

    const search = screen.getByLabelText('Filter org chart by name, role, or shift');
    fireEvent.change(search, { target: { value: '10PM' } });

    expect(screen.getByRole('status').textContent).toBe('1 match');
    expect(container.querySelectorAll('.org-canvas .org-card--match').length).toBe(1);
    expect(container.querySelectorAll('.org-canvas .org-card--dimmed').length).toBe(SAMPLE_POSITIONS.length - 1);

    fireEvent.click(screen.getByLabelText('Clear search'));
    expect(container.querySelectorAll('.org-canvas .org-card--dimmed').length).toBe(0);
  });

  it('opens the position modal when clicking a person card in edit mode', () => {
    const { container } = render(
      <OrgChart
        orgId="org-1"
        role="admin"
        canEdit={true}
        isAdmin={true}
        initialPositions={SAMPLE_POSITIONS}
        users={[]}
        operators={[]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit Org Chart' }));
    const rowButton = container.querySelector('.org-canvas .org-card--row[role="button"]') as HTMLElement;
    expect(rowButton).toBeTruthy();
    fireEvent.click(rowButton);

    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
