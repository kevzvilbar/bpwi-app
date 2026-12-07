import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { NwrbPermitteeProfile } from '../nwrb-extraction.ts';
import {
  NWRB_DEFAULT_PROFILE_KEY,
  groupSourcesByProfile,
  isMissingNwrbProfileSchemaError,
  orderSourcesByProfile,
  resolveSourcePermittee,
  type NwrbExtraPermitteeProfile,
} from '../nwrb-profiles.ts';

const base: NwrbPermitteeProfile = {
  organization_id: 'org',
  permittee_name: 'BP Waterworks Inc.',
  mailing_address: 'Bacoor',
  contact_person: 'Default Contact',
  email: 'a@b.c',
  tel_nos: '1',
  mobile_nos: '2',
  fax_nos: '3',
  default_prepared_by_name: 'Kevin Vilbar',
  default_prepared_by_title: 'Plant Operations Head',
  default_submitted_by_name: 'Default Submitter',
  default_submitted_by_title: 'BU HEAD',
};

const wake: NwrbExtraPermitteeProfile = {
  id: 'p-wake',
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
  default_submitted_by_name: 'Wake Submitter',
  default_submitted_by_title: '',
  sort_order: 100,
};

const s = (id: string, profile?: string | null) => ({ id, permittee_profile_id: profile ?? null });

describe('NWRB permittee profiles', () => {
  it('uses the default profile when a source has no profile or an unknown one', () => {
    assert.equal(resolveSourcePermittee(s('a'), base, [wake]), base);
    assert.equal(resolveSourcePermittee(s('a', 'deleted'), base, [wake]), base);
  });

  it('uses the profile grantee/address and falls back to default signatories only where blank', () => {
    const r = resolveSourcePermittee(s('a', 'p-wake'), base, [wake]);
    assert.equal(r.permittee_name, 'Wakeboard Water Co.');
    assert.equal(r.mailing_address, 'Wakeboard Rd.');
    assert.equal(r.contact_person, ''); // contact details are the profile's own, never borrowed
    assert.equal(r.default_prepared_by_name, 'Kevin Vilbar'); // blank -> default
    assert.equal(r.default_prepared_by_title, 'Plant Operations Head');
    assert.equal(r.default_submitted_by_name, 'Wake Submitter'); // own value wins
    assert.equal(r.default_submitted_by_title, 'BU HEAD'); // blank -> default
    assert.equal(r.organization_id, 'org');
  });

  it('groups sources default-first then by profile, omits empty groups and keeps source order', () => {
    const other: NwrbExtraPermitteeProfile = { ...wake, id: 'p-other', profile_name: 'Another', sort_order: 50 };
    const srcs = [s('1', 'p-wake'), s('2'), s('3', 'p-other'), s('4', 'p-wake'), s('5')];
    const groups = groupSourcesByProfile(srcs, base, [wake, other]);
    assert.deepEqual(groups.map((g) => g.key), [NWRB_DEFAULT_PROFILE_KEY, 'p-other', 'p-wake']);
    assert.deepEqual(groups[0].sources.map((x) => x.id), ['2', '5']);
    assert.deepEqual(groups[2].sources.map((x) => x.id), ['1', '4']);
    assert.deepEqual(orderSourcesByProfile(srcs, base, [wake, other]).map((x) => x.id), ['2', '5', '3', '1', '4']);
    assert.deepEqual(groupSourcesByProfile([s('2')], base, [wake]).map((g) => g.key), [NWRB_DEFAULT_PROFILE_KEY]);
  });

  it('treats sources of a deleted profile as default and works with no extra profiles', () => {
    const groups = groupSourcesByProfile([s('1', 'gone'), s('2')], base, []);
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].sources.map((x) => x.id), ['1', '2']);
  });

  it('recognises a missing profile schema (column or table) but not unrelated errors', () => {
    assert.equal(isMissingNwrbProfileSchemaError({ code: '42703', message: 'column nwrb_sources.permittee_profile_id does not exist' }), true);
    assert.equal(isMissingNwrbProfileSchemaError({ code: 'PGRST205', message: "Could not find the table 'public.nwrb_permittee_profiles'" }), true);
    assert.equal(isMissingNwrbProfileSchemaError({ code: '23505', message: 'duplicate key' }), false);
    assert.equal(isMissingNwrbProfileSchemaError(null), false);
  });
});
