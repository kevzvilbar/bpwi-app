'use client';

import { useState } from 'react';
import type { PmLocationRow } from '@/lib/pm-locations';
import { NWRB_DEFAULT_PROFILE_KEY, type NwrbExtraPermitteeProfile } from '@/lib/nwrb-profiles';
import type {
  NwrbPermitteeProfile,
  NwrbSourceRow,
} from '@/lib/nwrb-extraction';
import {
  buildSourcePayload,
  permitteeFormFrom,
  permitteeRowFields,
  sourceFormFrom,
  type PermitteeFormState,
  type SourceFormState,
} from '@/lib/nwrb-setup-form';
import { deleteNwrbExtraProfile, saveNwrbExtraProfile, saveNwrbSource, seedNwrbSourcesRpc, upsertNwrbDefaultPermittee } from '@/lib/browser/nwrb-api';
import { FormField, Modal, SegmentedTabs } from '@/components/ui';
import NwrbSourcePane from './NwrbSourcePane';

export interface NwrbSourceSetupModalProps {
  open: boolean;
  onClose: () => void;
  orgId: string;
  userId: string;
  permittee: NwrbPermitteeProfile;
  /** Extra permittee profiles (migration 064). */
  profiles?: NwrbExtraPermitteeProfile[];
  sources: NwrbSourceRow[];
  pmLocations: PmLocationRow[];
  initialSourceId?: string | null;
  onSaved: () => void;
}

export default function NwrbSourceSetupModal({
  open,
  onClose,
  orgId,
  userId,
  permittee,
  profiles = [],
  sources,
  pmLocations,
  initialSourceId = null,
  onSaved,
}: NwrbSourceSetupModalProps) {
  const [tab, setTab] = useState<'permittee' | 'sources'>(initialSourceId ? 'sources' : 'permittee');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Permittee profile selector: the default profile, an extra profile id, or '__new__'
  const [profileKey, setProfileKey] = useState<string>(NWRB_DEFAULT_PROFILE_KEY);
  const [assignedSourceIds, setAssignedSourceIds] = useState<string[]>([]);
  const isDefaultProfile = profileKey === NWRB_DEFAULT_PROFILE_KEY;
  const isNewProfile = profileKey === '__new__';

  // Form state lives in two plain objects; see lib/nwrb-setup-form.ts for the row <-> form mapping.
  const [pf, setPf] = useState<PermitteeFormState>(() => permitteeFormFrom(permittee));
  const setP = <K extends keyof PermitteeFormState>(key: K, value: PermitteeFormState[K]) =>
    setPf((prev) => ({ ...prev, [key]: value }));

  const firstId = initialSourceId && sources.some((s) => s.id === initialSourceId)
    ? initialSourceId
    : sources[0]?.id ?? '__new__';
  const [selectedSourceId, setSelectedSourceId] = useState<string>(firstId);
  const [sf, setSf] = useState<SourceFormState>(() => sourceFormFrom(sources.find((s) => s.id === firstId) ?? null));
  const setS = <K extends keyof SourceFormState>(key: K, value: SourceFormState[K]) =>
    setSf((prev) => ({ ...prev, [key]: value }));

  function resetMessages() {
    setError('');
    setStatusMsg('');
  }

  function loadSourceIntoForm(nextId: string) {
    setSelectedSourceId(nextId);
    resetMessages();
    setSf(sourceFormFrom(sources.find((s) => s.id === nextId) ?? null));
  }

  function loadProfileIntoForm(nextKey: string) {
    setProfileKey(nextKey);
    resetMessages();
    if (nextKey === NWRB_DEFAULT_PROFILE_KEY) {
      setPf(permitteeFormFrom(permittee));
      setAssignedSourceIds([]);
      return;
    }
    const prof = profiles.find((x) => x.id === nextKey) ?? null;
    setPf(permitteeFormFrom(prof));
    setAssignedSourceIds(prof ? sources.filter((src) => src.permittee_profile_id === prof.id).map((src) => src.id) : []);
  }

  function toggleAssigned(id: string) {
    setAssignedSourceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function saveExtraProfile() {
    const label = pf.profileName.trim();
    if (!label) {
      setError('Profile name is required (e.g. "Wakeboard wells").');
      return;
    }
    if (profiles.some((x) => x.id !== profileKey && x.profile_name.trim().toLowerCase() === label.toLowerCase())) {
      setError('Another permittee profile already uses that name.');
      return;
    }
    setBusy(true);
    resetMessages();
    const row = {
      organization_id: orgId,
      profile_name: label,
      ...permitteeRowFields(pf),
      updated_by: userId || null,
      updated_at: new Date().toISOString(),
    };
    const res = await saveNwrbExtraProfile({
      profileKey,
      isNewProfile,
      row,
      sources,
      assignedSourceIds,
    });
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    if (res.profileId) setProfileKey(res.profileId);
    setStatusMsg(`Saved "${label}" with ${assignedSourceIds.length} well/plant source(s).`);
    onSaved();
  }

  async function deleteExtraProfile() {
    if (isDefaultProfile || isNewProfile) return;
    const inUse = sources.filter((src) => src.permittee_profile_id === profileKey).length;
    const ok = window.confirm(
      `Delete the "${pf.profileName.trim() || 'this'}" profile? ${inUse} source(s) will go back to the default profile.`,
    );
    if (!ok) return;
    setBusy(true);
    resetMessages();
    const { error: delErr } = await deleteNwrbExtraProfile(profileKey);
    setBusy(false);
    if (delErr) {
      setError(delErr);
      return;
    }
    setStatusMsg('Profile deleted. Its sources now use the default profile.');
    loadProfileIntoForm(NWRB_DEFAULT_PROFILE_KEY);
    onSaved();
  }

  async function savePermittee() {
    if (!isDefaultProfile) {
      await saveExtraProfile();
      return;
    }
    setBusy(true);
    resetMessages();
    const { error: upErr } = await upsertNwrbDefaultPermittee({
      organization_id: orgId,
      ...permitteeRowFields(pf),
      updated_by: userId || null,
      updated_at: new Date().toISOString(),
    });
    setBusy(false);
    if (upErr) {
      setError(upErr);
      return;
    }
    setStatusMsg('Permittee profile saved.');
    onSaved();
  }

  async function saveSource() {
    const built = buildSourcePayload(sf, { orgId, hasProfiles: profiles.length > 0 });
    if (built.error !== null) {
      setError(built.error);
      return;
    }
    setBusy(true);
    resetMessages();
    const res = await saveNwrbSource(selectedSourceId, built.payload);
    setBusy(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    if (res.id && (!selectedSourceId || selectedSourceId === '__new__')) {
      setSelectedSourceId(res.id);
    }
    setStatusMsg(`Saved NWRB permit & meter config for ${built.sourceName}.`);
    onSaved();
  }

  async function syncFromSites() {
    setBusy(true);
    resetMessages();
    const { count: added, error: rpcErr } = await seedNwrbSourcesRpc(
      orgId,
      'Failed to sync from Sites & Wells.',
    );
    setBusy(false);
    if (rpcErr) {
      setError(rpcErr);
      return;
    }
    setStatusMsg(
      added > 0
        ? `Added ${added} active well / Pavia Plant source(s).`
        : 'All active wells & Pavia Plant are already listed.',
    );
    onSaved();
  }

  const facilityLocations = pmLocations.filter(
    (l) =>
      l.is_active !== false &&
      (l.name.trim().toLowerCase() !== 'wakeboard plant' || l.id === sf.locationId) &&
      (l.site_type === 'well' || l.site_type === 'plant' || l.site_type === 'other' || !l.site_type),
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={busy}
      size="lg"
      title="Permittee Profile & NWRB Source Setup"
      subtitle="Boxes 1–3 on NWRB-MED-21-Ro (saved per organization and per well/plant)"
      titleId="nwrb-setup-modal-title"
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            Close
          </button>
          {tab === 'permittee' ? (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void savePermittee()}>
              {busy ? 'Saving…' : isDefaultProfile ? 'Save Default Profile' : isNewProfile ? 'Create Profile' : 'Save Profile'}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void saveSource()}>
              {busy ? 'Saving…' : selectedSourceId === '__new__' ? 'Create Source' : 'Save Source Settings'}
            </button>
          )}
        </>
      }
    >
      <div className="stack-md">
        <div className="row-between-wrap u-gap-8px">
          <SegmentedTabs
            ariaLabel="NWRB setup section"
            size="sm"
            value={tab}
            onChange={(next) => {
              setTab(next);
              setError('');
              setStatusMsg('');
            }}
            items={[
              { id: 'permittee', label: `1. Permittee Profiles${profiles.length > 0 ? ` (${profiles.length + 1})` : ''}` },
              { id: 'sources', label: `2. Permitted Sources (${sources.length})` },
            ]}
          />
          {tab === 'sources' && (
            <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void syncFromSites()}>
              ↻ Sync Active Wells &amp; Pavia Plant
            </button>
          )}
        </div>

        {error && (
          <div className="alert-banner alert-danger" role="alert">
            {error}
          </div>
        )}
        {statusMsg && (
          <div className="alert-banner alert-ok" role="status">
            {statusMsg}
          </div>
        )}

        {tab === 'permittee' ? (
          <div className="stack-sm">
            <FormField label="Permittee profile">
              <select className="input" value={profileKey} onChange={(e) => loadProfileIntoForm(e.target.value)}>
                <option value={NWRB_DEFAULT_PROFILE_KEY}>Default profile — {permittee.permittee_name || 'not set'}</option>
                {profiles.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.profile_name} — {x.permittee_name || 'permittee not set'}
                  </option>
                ))}
                <option value="__new__">+ Add permittee profile (different grantee / address)</option>
              </select>
            </FormField>
            {isDefaultProfile ? (
              <div className="text-secondary-xs">
                Wells that are not assigned to another profile use this default profile.
              </div>
            ) : (
              <FormField label="Profile name * (label shown on the NWRB screen)">
                <input className="input" value={pf.profileName} onChange={(e) => setP('profileName', e.target.value)} placeholder="e.g. Wakeboard wells" />
              </FormField>
            )}
            <FormField label="Permittee / Grantee">
              <input className="input" value={pf.permName} onChange={(e) => setP('permName', e.target.value)} placeholder="e.g. BP Waterworks, Inc." />
            </FormField>
            <FormField label="Mailing Address">
              <input className="input" value={pf.mailingAddr} onChange={(e) => setP('mailingAddr', e.target.value)} placeholder="Company mailing address" />
            </FormField>
            <div className="form-grid-sm">
              <FormField label="Contact Person">
                <input className="input" value={pf.contactPerson} onChange={(e) => setP('contactPerson', e.target.value)} />
              </FormField>
              <FormField label="E-mail Add">
                <input className="input" type="email" value={pf.email} onChange={(e) => setP('email', e.target.value)} />
              </FormField>
            </div>
            <div className="grid-3 u-gap-10px">
              <FormField label="Tel. No/s.">
                <input className="input" value={pf.telNos} onChange={(e) => setP('telNos', e.target.value)} />
              </FormField>
              <FormField label="Mobile No.">
                <input className="input" value={pf.mobileNos} onChange={(e) => setP('mobileNos', e.target.value)} />
              </FormField>
              <FormField label="Fax No/s.">
                <input className="input" value={pf.faxNos} onChange={(e) => setP('faxNos', e.target.value)} />
              </FormField>
            </div>
            <div className="field-subpanel stack-xs">
              <strong className="text-sm">
                {isDefaultProfile ? 'Default Signatories (Prepared by / Submitted by)' : 'Signatories for this profile (Prepared by / Submitted by)'}
              </strong>
              {!isDefaultProfile && (
                <div className="text-secondary-xs">Leave a field blank to use the default profile&apos;s signatory.</div>
              )}
              <div className="form-grid-sm">
                <FormField label="Prepared by (Printed Name)">
                  <input className="input" value={pf.prepName} onChange={(e) => setP('prepName', e.target.value)} placeholder="e.g. ANDREA FAITH P. GALON" />
                </FormField>
                <FormField label="Prepared by (Position)">
                  <input className="input" value={pf.prepTitle} onChange={(e) => setP('prepTitle', e.target.value)} placeholder="e.g. PROJECT HEAD" />
                </FormField>
                <FormField label="Submitted by (Printed Name)">
                  <input className="input" value={pf.subName} onChange={(e) => setP('subName', e.target.value)} placeholder="e.g. ENGR. HERNAN TALAVERA" />
                </FormField>
                <FormField label="Submitted by (Position)">
                  <input className="input" value={pf.subTitle} onChange={(e) => setP('subTitle', e.target.value)} placeholder="e.g. BU HEAD - ILOILO" />
                </FormField>
              </div>
            </div>

            {isDefaultProfile ? (
              profiles.length > 0 && (
                <div className="field-subpanel stack-xs">
                  <strong className="text-sm">Wells &amp; plants using the default profile</strong>
                  <div className="text-secondary-xs">
                    {sources
                      .filter((src) => !src.permittee_profile_id || !profiles.some((x) => x.id === src.permittee_profile_id))
                      .map((src) => src.source_name)
                      .join(', ') || 'None — every source is assigned to another profile.'}
                  </div>
                </div>
              )
            ) : (
              <div className="field-subpanel stack-xs">
                <strong className="text-sm">Wells &amp; plants under this profile ({assignedSourceIds.length})</strong>
                <div className="text-secondary-xs">
                  Checked sources print this profile&apos;s permittee, address and signatories. Unchecked sources keep their
                  current profile.
                </div>
                <div className="stack-xs x-8e1a7d">
                  {sources.length === 0 && <div className="text-secondary-xs">No sources yet. Add them in tab 2.</div>}
                  {sources.map((src) => {
                    const otherProfile =
                      src.permittee_profile_id && src.permittee_profile_id !== profileKey
                        ? profiles.find((x) => x.id === src.permittee_profile_id)
                        : null;
                    return (
                      <label key={src.id} className="row-xs u-bd02d9c">
                        <input
                          type="checkbox"
                          checked={assignedSourceIds.includes(src.id)}
                          onChange={() => toggleAssigned(src.id)}
                        />
                        <span>
                          {src.source_name}
                          {!src.is_active ? ' (Inactive)' : ''}
                          {otherProfile && !assignedSourceIds.includes(src.id) ? (
                            <span className="text-secondary-xs"> · currently in “{otherProfile.profile_name}”</span>
                          ) : null}
                          {otherProfile && assignedSourceIds.includes(src.id) ? (
                            <span className="text-secondary-xs"> · will move from “{otherProfile.profile_name}”</span>
                          ) : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {!isNewProfile && (
                  <div>
                    <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void deleteExtraProfile()}>
                      Delete this profile
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <NwrbSourcePane
            sf={sf}
            setS={setS}
            sources={sources}
            profiles={profiles}
            permittee={permittee}
            facilityLocations={facilityLocations}
            selectedSourceId={selectedSourceId}
            onSelectSource={loadSourceIntoForm}
          />
        )}
      </div>
    </Modal>
  );
}
