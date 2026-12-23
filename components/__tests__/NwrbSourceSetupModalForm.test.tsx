import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import NwrbSourceSetupModal from '@/components/nwrb/NwrbSourceSetupModal';
import type { NwrbPermitteeProfile, NwrbSourceRow } from '@/lib/nwrb-extraction';

const saveNwrbSource = vi.fn();
const upsertNwrbDefaultPermittee = vi.fn();

vi.mock('@/lib/browser/nwrb-api', () => ({
  saveNwrbSource: (...a: unknown[]) => saveNwrbSource(...a),
  upsertNwrbDefaultPermittee: (...a: unknown[]) => upsertNwrbDefaultPermittee(...a),
  deleteNwrbExtraProfile: vi.fn(),
  saveNwrbExtraProfile: vi.fn(),
  seedNwrbSourcesRpc: vi.fn(),
}));

const permittee = {
  organization_id: 'org', permittee_name: 'BP Waterworks', mailing_address: 'Iloilo', contact_person: 'Ana',
  email: 'a@b.c', tel_nos: '', mobile_nos: '', fax_nos: '', default_prepared_by_name: '', default_prepared_by_title: '',
  default_submitted_by_name: '', default_submitted_by_title: '',
} as unknown as NwrbPermitteeProfile;

function src(id: string, name: string, lps: number | null): NwrbSourceRow {
  return {
    id, organization_id: 'org', location_id: null, source_name: name, source_kind: 'groundwater', permit_type: 'water_permit',
    permit_no: `P-${id}`, purpose: 'Domestic / Municipal', granted_lps: lps, date_issued: null, source_location: '',
    nwrb_tag_no: '', latitude: '', longitude: '', permittee_override: null, permittee_profile_id: null, meter_brand: '',
    meter_serial_no: '', meter_size: '', is_meter_tested: null, test_result: '', date_tested: null, testing_lab: '',
    pavia_meter_column: null, is_active: true, sort_order: 0,
  } as unknown as NwrbSourceRow;
}

const sources = [src('s1', 'BAR Well 1', 12.5), src('s2', 'LEG Well 2', null)];

function open(initialSourceId: string | null = 's1', onSaved = vi.fn()) {
  render(
    <NwrbSourceSetupModal
      open onClose={() => {}} orgId="org" userId="u1" permittee={permittee} profiles={[]} sources={sources}
      pmLocations={[]} initialSourceId={initialSourceId} onSaved={onSaved}
    />,
  );
  return onSaved;
}

describe('NwrbSourceSetupModal form state', () => {
  beforeEach(() => {
    saveNwrbSource.mockReset().mockResolvedValue({ error: null, id: 's1' });
    upsertNwrbDefaultPermittee.mockReset().mockResolvedValue({ error: null });
  });
  afterEach(cleanup);

  it('loads the initial source, saves an edited, trimmed payload, and reports success', async () => {
    const onSaved = open('s1');
    const name = screen.getByDisplayValue('BAR Well 1');
    fireEvent.change(name, { target: { value: '  BAR Well 1B ' } });
    fireEvent.change(screen.getByDisplayValue('12.5'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Source Settings' }));
    await waitFor(() => expect(saveNwrbSource).toHaveBeenCalledTimes(1));
    const [id, payload] = saveNwrbSource.mock.calls[0];
    expect(id).toBe('s1');
    expect(payload).toMatchObject({ source_name: 'BAR Well 1B', granted_lps: 15, permit_no: 'P-s1', organization_id: 'org' });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(screen.getByRole('status').textContent).toContain('BAR Well 1B');
  });

  it('switching source replaces every field and does not leak the previous values', () => {
    open('s1');
    fireEvent.change(screen.getByDisplayValue('BAR Well 1'), { target: { value: 'Edited but unsaved' } });
    const picker = screen.getByLabelText(/Select Source to Edit or Add New/i) as HTMLSelectElement;
    fireEvent.change(picker, { target: { value: 's2' } });
    expect(screen.getByDisplayValue('LEG Well 2')).toBeTruthy();
    expect(screen.getByDisplayValue('P-s2')).toBeTruthy();
    expect(screen.queryByDisplayValue('Edited but unsaved')).toBeNull();
    expect((screen.getByPlaceholderText('e.g. 12.5') as HTMLInputElement).value).toBe('');
  });

  it('blocks saving without a source name and an invalid lps, without calling the API', async () => {
    open('s1');
    fireEvent.change(screen.getByDisplayValue('BAR Well 1'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Source Settings' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Name of Source is required');
    fireEvent.change(screen.getByPlaceholderText(/Source name|e\.g\. BAR Well 1/i), { target: { value: 'X' } });
    fireEvent.change(screen.getByDisplayValue('12.5'), { target: { value: '-3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Source Settings' }));
    expect((await screen.findByRole('alert')).textContent).toContain('must be 0 or greater');
    expect(saveNwrbSource).not.toHaveBeenCalled();
  });

  it('saves the default permittee profile with trimmed values', async () => {
    open(null);
    fireEvent.change(screen.getByDisplayValue('BP Waterworks'), { target: { value: ' New Co ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Default Profile' }));
    await waitFor(() => expect(upsertNwrbDefaultPermittee).toHaveBeenCalledTimes(1));
    expect(upsertNwrbDefaultPermittee.mock.calls[0][0]).toMatchObject({
      organization_id: 'org', permittee_name: 'New Co', mailing_address: 'Iloilo', updated_by: 'u1',
    });
  });
});
