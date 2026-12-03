import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import PmTaskEditorModal from '@/components/pm/PmTaskEditorModal';
import type { PmLocationOption } from '@/lib/pm-locations';
import type { PmActivityChip, PmDraft } from '@/lib/pm-planner-helpers';

const CHIPS: PmActivityChip[] = [
  { type: 'FLUSH', label: 'Line Flushing', short: 'Flushing', color: '#0284c7', count: 0, sort: 0 },
  { type: 'TANK', label: 'Tank Cleaning', short: 'Tank Cleaning', color: '#0d9488', count: 0, sort: 1 },
  { type: 'PULL', label: 'Deep Well Pump & Motor Pull-out', short: 'Pull-out', color: '#db2777', count: 0, sort: 2 },
];

const CATALOG: PmLocationOption[] = [
  { name: 'Pavia Plant', source: 'pm_locations', area_code: 'PLANT', site_type: 'plant', tank_type: 'none', is_active: true },
  { name: 'Wakeboard Well 2', source: 'pm_locations', area_code: 'PLANT', site_type: 'well', tank_type: 'none', inventory_site_name: 'Wakeboard Plant', is_active: true },
  { name: 'Wakeboard Channel', source: 'pm_locations', area_code: 'PLANT', site_type: 'sedimentation', tank_type: 'sedimentation', inventory_site_name: 'Wakeboard Plant', is_active: true },
  { name: 'BAR Well 1', source: 'pm_locations', area_code: 'BAR', site_type: 'well', tank_type: 'ewt', is_active: true },
  { name: 'DHP Phase 1', source: 'pm_locations', area_code: 'DHP', site_type: 'zone', tank_type: 'none', is_active: true },
  { name: 'PRR Village 2', source: 'pm_locations', area_code: 'PRR', site_type: 'zone', tank_type: 'none', is_active: true },
  { name: 'LEG Site 3', source: 'pm_locations', area_code: 'LEG', site_type: 'zone', tank_type: 'none', is_active: true },
  { name: 'LEG Tank 1', source: 'pm_locations', area_code: 'LEG', site_type: 'tank', tank_type: 'ewt', is_active: true },
  { name: 'LEG Well 2', source: 'pm_locations', area_code: 'LEG', site_type: 'well', tank_type: 'none', is_active: false },
];

function makeDraft(overrides: Partial<PmDraft> = {}): PmDraft {
  return {
    typeKey: 'FLUSH',
    custom: '',
    locations: [],
    locationQuery: '',
    splitLocations: false,
    asset: '',
    assignees: [],
    completedBy: [],
    date: '2026-12-03',
    status: 'planned',
    remarks: '',
    recurrence: {
      mode: 'none',
      endMode: 'count',
      until: '2027-06-03',
      count: 6,
      customInterval: 1,
      customUnit: 'month',
      customWeekDays: [],
      customMonthMode: 'date',
      customMonthNth: 1,
      customMonthDow: 1,
      sundayRule: 'keep',
    },
    ...overrides,
  };
}

function Harness({ initialDraft }: { initialDraft: PmDraft }) {
  const [draft, setDraft] = useState<PmDraft | null>(initialDraft);
  if (!draft) return null;
  return (
    <PmTaskEditorModal
      canEdit
      draft={draft}
      setDraft={setDraft}
      busy={false}
      onSave={vi.fn()}
      onRequestRemove={vi.fn()}
      activityChips={CHIPS}
      operators={[{ id: 'op-1', full_name: 'Alice Santos', phone_number: null }]}
      holidayByDate={new Map()}
      getOperatorConflict={() => null}
      savedLocationCatalog={CATALOG}
      onOpenManageLocations={vi.fn()}
      gensets={[]}
    />
  );
}

describe('PmTaskEditorModal interactive activity location filtering', () => {
  it('shows only active wells for Pump & Motor Pull-out, and Phases/Villages/Sites & Wells without tanks for Flushing', async () => {
    const user = userEvent.setup();
    render(<Harness initialDraft={makeDraft({ typeKey: 'FLUSH' })} />);

    // Flushing scope
    expect(screen.getByText(/\(Phases, Villages, Sites & Wells\)/i)).toBeInTheDocument();
    const combobox = screen.getByRole('combobox', { name: /Locations \/ areas/i });
    await user.click(combobox);

    let listbox = screen.getByRole('listbox');
    expect(within(listbox).getByRole('option', { name: /DHP Phase 1/i })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /PRR Village 2/i })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /LEG Site 3/i })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /BAR Well 1/i })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /Wakeboard Well 2/i })).toBeInTheDocument();
    expect(within(listbox).queryByRole('option', { name: /LEG Tank 1/i })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: /Wakeboard Channel/i })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: /Pavia Plant/i })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: /LEG Well 2/i })).toBeNull();

    // Switch to Deep Well Pump & Motor Pull-out -> wells only
    await user.selectOptions(screen.getByLabelText(/Activity/i), 'PULL');
    expect(screen.getByText(/\(Wells only\)/i)).toBeInTheDocument();

    await user.click(combobox);
    listbox = screen.getByRole('listbox');
    expect(within(listbox).getByRole('option', { name: /BAR Well 1/i })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /Wakeboard Well 2/i })).toBeInTheDocument();
    expect(within(listbox).queryByRole('option', { name: /DHP Phase 1/i })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: /PRR Village 2/i })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: /LEG Site 3/i })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: /LEG Tank 1/i })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: /Wakeboard Channel/i })).toBeNull();
    expect(within(listbox).queryByRole('option', { name: /LEG Well 2/i })).toBeNull();
  });

  it('drops incompatible selected tank locations when switching to Pump & Motor Pull-out on a new task', async () => {
    const user = userEvent.setup();
    render(<Harness initialDraft={makeDraft({ typeKey: 'TANK', locations: ['LEG Tank 1'] })} />);

    expect(screen.getByRole('button', { name: 'Remove LEG Tank 1' })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/Activity/i), 'PULL');

    expect(screen.queryByRole('button', { name: 'Remove LEG Tank 1' })).toBeNull();
  });
});
