import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NwrbSourceSetupModal from '@/components/nwrb/NwrbSourceSetupModal';
import type { NwrbPermitteeProfile, NwrbSourceRow } from '@/lib/nwrb-extraction';
import type { NwrbExtraPermitteeProfile } from '@/lib/nwrb-profiles';

const calls: Array<{ table: string; op: string; payload?: unknown; ids?: string[] }> = [];

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => ({
      insert: (payload: unknown) => {
        calls.push({ table, op: 'insert', payload });
        return { select: () => ({ single: async () => ({ data: { id: 'new-prof' }, error: null }) }) };
      },
      update: (payload: unknown) => ({
        eq: async () => {
          calls.push({ table, op: 'update', payload });
          return { error: null };
        },
        in: async (_col: string, ids: string[]) => {
          calls.push({ table, op: 'update-in', payload, ids });
          return { error: null };
        },
      }),
    }),
  }),
}));

const permittee: NwrbPermitteeProfile = {
  organization_id: 'org',
  permittee_name: 'BP Waterworks Inc.',
  mailing_address: 'Bacoor',
  contact_person: '',
  email: '',
  tel_nos: '',
  mobile_nos: '',
  fax_nos: '',
  default_prepared_by_name: 'Kevin Vilbar',
  default_prepared_by_title: 'Plant Operations Head',
  default_submitted_by_name: '',
  default_submitted_by_title: '',
};

const profile: NwrbExtraPermitteeProfile = {
  id: 'p1',
  organization_id: 'org',
  profile_name: 'Wakeboard wells',
  permittee_name: 'Wakeboard Water Co.',
  mailing_address: 'Wakeboard Rd.',
  contact_person: '',
  email: '',
  tel_nos: '',
  mobile_nos: '',
  fax_nos: '',
  default_prepared_by_name: '',
  default_prepared_by_title: '',
  default_submitted_by_name: '',
  default_submitted_by_title: '',
  sort_order: 100,
};

const src = (id: string, name: string, profileId: string | null = null): NwrbSourceRow =>
  ({
    id,
    organization_id: 'org',
    location_id: null,
    source_name: name,
    source_kind: 'groundwater',
    permit_type: 'water_permit',
    permit_no: '',
    purpose: 'Domestic / Municipal',
    granted_lps: null,
    date_issued: null,
    source_location: '',
    nwrb_tag_no: '',
    latitude: '',
    longitude: '',
    permittee_override: null,
    permittee_profile_id: profileId,
    meter_brand: '',
    meter_serial_no: '',
    meter_size: '',
    is_meter_tested: null,
    test_result: '',
    date_tested: null,
    testing_lab: '',
    pavia_meter_column: null,
    is_active: true,
    sort_order: 1,
  }) as NwrbSourceRow;

function setup() {
  const onSaved = vi.fn();
  render(
    <NwrbSourceSetupModal
      open
      onClose={() => {}}
      orgId="org"
      userId="u1"
      permittee={permittee}
      profiles={[profile]}
      sources={[src('s1', 'BAR Well 1'), src('s2', 'Wakeboard Well 1', 'p1'), src('s3', 'Wakeboard Well 2')]}
      pmLocations={[]}
      onSaved={onSaved}
    />,
  );
  return { onSaved };
}

describe('NwrbSourceSetupModal permittee profiles', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('shows the wells assigned to a profile as checked and loads its own grantee', async () => {
    setup();
    await userEvent.selectOptions(screen.getByLabelText('Permittee profile'), 'p1');
    expect(screen.getByDisplayValue('Wakeboard Water Co.')).toBeInTheDocument();
    expect((screen.getByLabelText(/Wakeboard Well 1/) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/Wakeboard Well 2/) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(/Leave a field blank to use the default profile/)).toBeInTheDocument();
  });

  it('assigns newly checked wells and releases unchecked ones when saving', async () => {
    const { onSaved } = setup();
    await userEvent.selectOptions(screen.getByLabelText('Permittee profile'), 'p1');
    fireEvent.click(screen.getByLabelText(/Wakeboard Well 2/));
    fireEvent.click(screen.getByLabelText(/Wakeboard Well 1/));
    await userEvent.click(screen.getByRole('button', { name: 'Save Profile' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const assign = calls.find((c) => c.op === 'update-in' && (c.payload as { permittee_profile_id: string | null }).permittee_profile_id === 'p1');
    const release = calls.find((c) => c.op === 'update-in' && (c.payload as { permittee_profile_id: string | null }).permittee_profile_id === null);
    expect(assign?.ids).toEqual(['s3']);
    expect(release?.ids).toEqual(['s2']);
  });

  it('requires a profile name before creating a new profile', async () => {
    setup();
    await userEvent.selectOptions(screen.getByLabelText('Permittee profile'), '__new__');
    await userEvent.click(screen.getByRole('button', { name: 'Create Profile' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Profile name is required/);
    expect(calls).toHaveLength(0);
  });
});
