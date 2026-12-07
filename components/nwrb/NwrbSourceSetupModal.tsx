'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import type { PmLocationRow } from '@/lib/pm-locations';
import { NWRB_DEFAULT_PROFILE_KEY, type NwrbExtraPermitteeProfile } from '@/lib/nwrb-profiles';
import type {
  NwrbPaviaMeterColumn,
  NwrbPermitteeProfile,
  NwrbPermitType,
  NwrbSourceKind,
  NwrbSourceRow,
} from '@/lib/nwrb-extraction';
import { FormField, Modal, SegmentedTabs } from '@/components/ui';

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
  const [profileName, setProfileName] = useState('');
  const [assignedSourceIds, setAssignedSourceIds] = useState<string[]>([]);
  const isDefaultProfile = profileKey === NWRB_DEFAULT_PROFILE_KEY;
  const isNewProfile = profileKey === '__new__';

  // Permittee form state
  const [permName, setPermName] = useState(permittee.permittee_name);
  const [mailingAddr, setMailingAddr] = useState(permittee.mailing_address);
  const [contactPerson, setContactPerson] = useState(permittee.contact_person);
  const [email, setEmail] = useState(permittee.email);
  const [telNos, setTelNos] = useState(permittee.tel_nos);
  const [mobileNos, setMobileNos] = useState(permittee.mobile_nos);
  const [faxNos, setFaxNos] = useState(permittee.fax_nos);
  const [prepName, setPrepName] = useState(permittee.default_prepared_by_name);
  const [prepTitle, setPrepTitle] = useState(permittee.default_prepared_by_title);
  const [subName, setSubName] = useState(permittee.default_submitted_by_name);
  const [subTitle, setSubTitle] = useState(permittee.default_submitted_by_title);

  // Selected source form state
  const firstId = initialSourceId && sources.some((s) => s.id === initialSourceId)
    ? initialSourceId
    : sources[0]?.id ?? '__new__';
  const [selectedSourceId, setSelectedSourceId] = useState<string>(firstId);
  const initialSrc = sources.find((s) => s.id === firstId) ?? null;

  const [sourceName, setSourceName] = useState(initialSrc?.source_name ?? '');
  const [locationId, setLocationId] = useState<string>(initialSrc?.location_id ?? '');
  const [sourceKind, setSourceKind] = useState<NwrbSourceKind>(initialSrc?.source_kind ?? 'groundwater');
  const [permitType, setPermitType] = useState<NwrbPermitType>(initialSrc?.permit_type ?? 'water_permit');
  const [permitNo, setPermitNo] = useState(initialSrc?.permit_no ?? '');
  const [purpose, setPurpose] = useState(initialSrc?.purpose ?? 'Domestic / Municipal');
  const [grantedLps, setGrantedLps] = useState(
    initialSrc?.granted_lps !== null && initialSrc?.granted_lps !== undefined ? String(initialSrc.granted_lps) : '',
  );
  const [dateIssued, setDateIssued] = useState(initialSrc?.date_issued ?? '');
  const [sourceLocation, setSourceLocation] = useState(initialSrc?.source_location ?? '');
  const [nwrbTagNo, setNwrbTagNo] = useState(initialSrc?.nwrb_tag_no ?? '');
  const [latitude, setLatitude] = useState(initialSrc?.latitude ?? '');
  const [longitude, setLongitude] = useState(initialSrc?.longitude ?? '');
  const [permitteeOverride, setPermitteeOverride] = useState(initialSrc?.permittee_override ?? '');
  const [sourceProfileId, setSourceProfileId] = useState<string>(initialSrc?.permittee_profile_id ?? '');
  const [meterBrand, setMeterBrand] = useState(initialSrc?.meter_brand ?? '');
  const [meterSerial, setMeterSerial] = useState(initialSrc?.meter_serial_no ?? '');
  const [meterSize, setMeterSize] = useState(initialSrc?.meter_size ?? '');
  const [isTested, setIsTested] = useState<'unknown' | 'yes' | 'no'>(
    initialSrc?.is_meter_tested === true ? 'yes' : initialSrc?.is_meter_tested === false ? 'no' : 'unknown',
  );
  const [testResult, setTestResult] = useState(initialSrc?.test_result ?? '');
  const [dateTested, setDateTested] = useState(initialSrc?.date_tested ?? '');
  const [testingLab, setTestingLab] = useState(initialSrc?.testing_lab ?? '');
  const [paviaCol, setPaviaCol] = useState<NwrbPaviaMeterColumn | ''>(initialSrc?.pavia_meter_column ?? '');
  const [isActive, setIsActive] = useState(initialSrc?.is_active ?? true);

  function loadSourceIntoForm(nextId: string) {
    setSelectedSourceId(nextId);
    setError('');
    setStatusMsg('');
    const src = sources.find((s) => s.id === nextId);
    if (!src) {
      setSourceName('');
      setLocationId('');
      setSourceKind('groundwater');
      setPermitType('water_permit');
      setPermitNo('');
      setPurpose('Domestic / Municipal');
      setGrantedLps('');
      setDateIssued('');
      setSourceLocation('');
      setNwrbTagNo('');
      setLatitude('');
      setLongitude('');
      setPermitteeOverride('');
      setSourceProfileId('');
      setMeterBrand('');
      setMeterSerial('');
      setMeterSize('');
      setIsTested('unknown');
      setTestResult('');
      setDateTested('');
      setTestingLab('');
      setPaviaCol('');
      setIsActive(true);
      return;
    }
    setSourceName(src.source_name);
    setLocationId(src.location_id ?? '');
    setSourceKind(src.source_kind);
    setPermitType(src.permit_type);
    setPermitNo(src.permit_no);
    setPurpose(src.purpose);
    setGrantedLps(src.granted_lps !== null && src.granted_lps !== undefined ? String(src.granted_lps) : '');
    setDateIssued(src.date_issued ?? '');
    setSourceLocation(src.source_location);
    setNwrbTagNo(src.nwrb_tag_no);
    setLatitude(src.latitude);
    setLongitude(src.longitude);
    setPermitteeOverride(src.permittee_override ?? '');
    setSourceProfileId(src.permittee_profile_id ?? '');
    setMeterBrand(src.meter_brand);
    setMeterSerial(src.meter_serial_no);
    setMeterSize(src.meter_size);
    setIsTested(src.is_meter_tested === true ? 'yes' : src.is_meter_tested === false ? 'no' : 'unknown');
    setTestResult(src.test_result);
    setDateTested(src.date_tested ?? '');
    setTestingLab(src.testing_lab);
    setPaviaCol(src.pavia_meter_column ?? '');
    setIsActive(src.is_active);
  }

  function loadProfileIntoForm(nextKey: string) {
    setProfileKey(nextKey);
    setError('');
    setStatusMsg('');
    if (nextKey === NWRB_DEFAULT_PROFILE_KEY) {
      setProfileName('');
      setPermName(permittee.permittee_name);
      setMailingAddr(permittee.mailing_address);
      setContactPerson(permittee.contact_person);
      setEmail(permittee.email);
      setTelNos(permittee.tel_nos);
      setMobileNos(permittee.mobile_nos);
      setFaxNos(permittee.fax_nos);
      setPrepName(permittee.default_prepared_by_name);
      setPrepTitle(permittee.default_prepared_by_title);
      setSubName(permittee.default_submitted_by_name);
      setSubTitle(permittee.default_submitted_by_title);
      setAssignedSourceIds([]);
      return;
    }
    const prof = profiles.find((x) => x.id === nextKey) ?? null;
    setProfileName(prof?.profile_name ?? '');
    setPermName(prof?.permittee_name ?? '');
    setMailingAddr(prof?.mailing_address ?? '');
    setContactPerson(prof?.contact_person ?? '');
    setEmail(prof?.email ?? '');
    setTelNos(prof?.tel_nos ?? '');
    setMobileNos(prof?.mobile_nos ?? '');
    setFaxNos(prof?.fax_nos ?? '');
    setPrepName(prof?.default_prepared_by_name ?? '');
    setPrepTitle(prof?.default_prepared_by_title ?? '');
    setSubName(prof?.default_submitted_by_name ?? '');
    setSubTitle(prof?.default_submitted_by_title ?? '');
    setAssignedSourceIds(prof ? sources.filter((src) => src.permittee_profile_id === prof.id).map((src) => src.id) : []);
  }

  function toggleAssigned(id: string) {
    setAssignedSourceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function saveExtraProfile() {
    const label = profileName.trim();
    if (!label) {
      setError('Profile name is required (e.g. "Wakeboard wells").');
      return;
    }
    if (profiles.some((x) => x.id !== profileKey && x.profile_name.trim().toLowerCase() === label.toLowerCase())) {
      setError('Another permittee profile already uses that name.');
      return;
    }
    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const sb = supabaseBrowser();
      const row = {
        organization_id: orgId,
        profile_name: label,
        permittee_name: permName.trim(),
        mailing_address: mailingAddr.trim(),
        contact_person: contactPerson.trim(),
        email: email.trim(),
        tel_nos: telNos.trim(),
        mobile_nos: mobileNos.trim(),
        fax_nos: faxNos.trim(),
        default_prepared_by_name: prepName.trim(),
        default_prepared_by_title: prepTitle.trim(),
        default_submitted_by_name: subName.trim(),
        default_submitted_by_title: subTitle.trim(),
        updated_by: userId || null,
        updated_at: new Date().toISOString(),
      };
      let profileId = profileKey;
      if (isNewProfile) {
        const { data, error: insErr } = await sb.from('nwrb_permittee_profiles').insert(row).select('id').single();
        if (insErr) throw insErr;
        profileId = data.id;
      } else {
        const { error: updErr } = await sb.from('nwrb_permittee_profiles').update(row).eq('id', profileKey);
        if (updErr) throw updErr;
      }

      // Sources that were in this profile but are now unchecked go back to the default profile.
      const previouslyAssigned = sources.filter((src) => src.permittee_profile_id === profileId).map((src) => src.id);
      const toRelease = previouslyAssigned.filter((id) => !assignedSourceIds.includes(id));
      const toAssign = assignedSourceIds.filter((id) => !previouslyAssigned.includes(id));
      if (toRelease.length > 0) {
        const { error: relErr } = await sb.from('nwrb_sources').update({ permittee_profile_id: null }).in('id', toRelease);
        if (relErr) throw relErr;
      }
      if (toAssign.length > 0) {
        const { error: asnErr } = await sb.from('nwrb_sources').update({ permittee_profile_id: profileId }).in('id', toAssign);
        if (asnErr) throw asnErr;
      }
      setProfileKey(profileId);
      setStatusMsg(`Saved "${label}" with ${assignedSourceIds.length} well/plant source(s).`);
      onSaved();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Could not save permittee profile.'));
    } finally {
      setBusy(false);
    }
  }

  async function deleteExtraProfile() {
    if (isDefaultProfile || isNewProfile) return;
    const inUse = sources.filter((src) => src.permittee_profile_id === profileKey).length;
    const ok = window.confirm(
      `Delete the "${profileName.trim() || 'this'}" profile? ${inUse} source(s) will go back to the default profile.`,
    );
    if (!ok) return;
    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const sb = supabaseBrowser();
      const { error: delErr } = await sb.from('nwrb_permittee_profiles').delete().eq('id', profileKey);
      if (delErr) throw delErr;
      setStatusMsg('Profile deleted. Its sources now use the default profile.');
      loadProfileIntoForm(NWRB_DEFAULT_PROFILE_KEY);
      onSaved();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Could not delete permittee profile.'));
    } finally {
      setBusy(false);
    }
  }

  async function savePermittee() {
    if (!isDefaultProfile) {
      await saveExtraProfile();
      return;
    }
    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const sb = supabaseBrowser();
      const { error: upErr } = await sb.from('nwrb_permittee_profile').upsert(
        {
          organization_id: orgId,
          permittee_name: permName.trim(),
          mailing_address: mailingAddr.trim(),
          contact_person: contactPerson.trim(),
          email: email.trim(),
          tel_nos: telNos.trim(),
          mobile_nos: mobileNos.trim(),
          fax_nos: faxNos.trim(),
          default_prepared_by_name: prepName.trim(),
          default_prepared_by_title: prepTitle.trim(),
          default_submitted_by_name: subName.trim(),
          default_submitted_by_title: subTitle.trim(),
          updated_by: userId || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'organization_id' },
      );
      if (upErr) throw upErr;
      setStatusMsg('Permittee profile saved.');
      onSaved();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Could not save permittee profile.'));
    } finally {
      setBusy(false);
    }
  }

  async function saveSource() {
    const cleanName = sourceName.trim();
    if (!cleanName) {
      setError('Name of Source is required.');
      return;
    }
    let parsedLps: number | null = null;
    if (grantedLps.trim()) {
      const n = Number(grantedLps.trim());
      if (!Number.isFinite(n) || n < 0) {
        setError('Amount of Water Granted (lps) must be 0 or greater.');
        return;
      }
      parsedLps = Math.round(n * 10000) / 10000;
    }

    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const sb = supabaseBrowser();
      const payload = {
        organization_id: orgId,
        location_id: locationId || null,
        source_name: cleanName,
        source_kind: sourceKind,
        permit_type: permitType,
        permit_no: permitNo.trim(),
        purpose: purpose.trim(),
        granted_lps: parsedLps,
        date_issued: dateIssued.trim() || null,
        source_location: sourceLocation.trim(),
        nwrb_tag_no: nwrbTagNo.trim(),
        latitude: latitude.trim(),
        longitude: longitude.trim(),
        permittee_override: permitteeOverride.trim() || null,
        // Only sent once profiles exist, so saving keeps working before migration 064 is applied.
        ...(profiles.length > 0 || sourceProfileId ? { permittee_profile_id: sourceProfileId || null } : {}),
        meter_brand: meterBrand.trim(),
        meter_serial_no: meterSerial.trim(),
        meter_size: meterSize.trim(),
        is_meter_tested: isTested === 'yes' ? true : isTested === 'no' ? false : null,
        test_result: testResult.trim(),
        date_tested: dateTested.trim() || null,
        testing_lab: testingLab.trim(),
        pavia_meter_column: paviaCol || null,
        is_active: isActive,
        updated_at: new Date().toISOString(),
      };

      if (selectedSourceId && selectedSourceId !== '__new__') {
        const { error: updErr } = await sb.from('nwrb_sources').update(payload).eq('id', selectedSourceId);
        if (updErr) throw updErr;
      } else {
        const { data: insData, error: insErr } = await sb
          .from('nwrb_sources')
          .insert(payload)
          .select('id')
          .single();
        if (insErr) throw insErr;
        if (insData?.id) setSelectedSourceId(insData.id);
      }
      setStatusMsg(`Saved NWRB permit & meter config for ${cleanName}.`);
      onSaved();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Could not save NWRB source.'));
    } finally {
      setBusy(false);
    }
  }

  async function syncFromSites() {
    setBusy(true);
    setError('');
    setStatusMsg('');
    try {
      const sb = supabaseBrowser();
      const { data, error: rpcErr } = await sb.rpc('seed_nwrb_sources_from_locations', { p_org_id: orgId });
      if (rpcErr) throw rpcErr;
      const added = typeof data === 'number' ? data : 0;
      setStatusMsg(
        added > 0
          ? `Added ${added} active well / Pavia Plant source(s).`
          : 'All active wells & Pavia Plant are already listed.',
      );
      onSaved();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to sync from Sites & Wells.'));
    } finally {
      setBusy(false);
    }
  }

  const facilityLocations = pmLocations.filter(
    (l) =>
      l.is_active !== false &&
      (l.name.trim().toLowerCase() !== 'wakeboard plant' || l.id === locationId) &&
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
        <div className="row-between-wrap" style={{ gap: 8 }}>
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
                <input className="input" value={profileName} onChange={(e) => setProfileName(e.target.value)} placeholder="e.g. Wakeboard wells" />
              </FormField>
            )}
            <FormField label="Permittee / Grantee">
              <input className="input" value={permName} onChange={(e) => setPermName(e.target.value)} placeholder="e.g. BP Waterworks, Inc." />
            </FormField>
            <FormField label="Mailing Address">
              <input className="input" value={mailingAddr} onChange={(e) => setMailingAddr(e.target.value)} placeholder="Company mailing address" />
            </FormField>
            <div className="form-grid-sm">
              <FormField label="Contact Person">
                <input className="input" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} />
              </FormField>
              <FormField label="E-mail Add">
                <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </FormField>
            </div>
            <div className="grid-3" style={{ gap: 10 }}>
              <FormField label="Tel. No/s.">
                <input className="input" value={telNos} onChange={(e) => setTelNos(e.target.value)} />
              </FormField>
              <FormField label="Mobile No.">
                <input className="input" value={mobileNos} onChange={(e) => setMobileNos(e.target.value)} />
              </FormField>
              <FormField label="Fax No/s.">
                <input className="input" value={faxNos} onChange={(e) => setFaxNos(e.target.value)} />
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
                  <input className="input" value={prepName} onChange={(e) => setPrepName(e.target.value)} placeholder="e.g. ANDREA FAITH P. GALON" />
                </FormField>
                <FormField label="Prepared by (Position)">
                  <input className="input" value={prepTitle} onChange={(e) => setPrepTitle(e.target.value)} placeholder="e.g. PROJECT HEAD" />
                </FormField>
                <FormField label="Submitted by (Printed Name)">
                  <input className="input" value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="e.g. ENGR. HERNAN TALAVERA" />
                </FormField>
                <FormField label="Submitted by (Position)">
                  <input className="input" value={subTitle} onChange={(e) => setSubTitle(e.target.value)} placeholder="e.g. BU HEAD - ILOILO" />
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
                <div className="stack-xs" style={{ maxHeight: 220, overflowY: 'auto' }}>
                  {sources.length === 0 && <div className="text-secondary-xs">No sources yet. Add them in tab 2.</div>}
                  {sources.map((src) => {
                    const otherProfile =
                      src.permittee_profile_id && src.permittee_profile_id !== profileKey
                        ? profiles.find((x) => x.id === src.permittee_profile_id)
                        : null;
                    return (
                      <label key={src.id} className="row-xs" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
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
          <div className="stack-sm">
            <div className="row-between-wrap" style={{ gap: 8 }}>
              <FormField label="Select Source to Edit or Add New">
                <select
                  className="input"
                  value={selectedSourceId}
                  onChange={(e) => loadSourceIntoForm(e.target.value)}
                >
                  {sources.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.source_name}{s.permit_no ? ` · WP ${s.permit_no}` : ''}{s.is_active ? '' : ' (Inactive)'}
                    </option>
                  ))}
                  <option value="__new__">+ Add Custom NWRB Source</option>
                </select>
              </FormField>
            </div>

            <div className="form-grid-sm">
              <FormField label="Name of Source *">
                <input className="input" value={sourceName} onChange={(e) => setSourceName(e.target.value)} placeholder="e.g. BAR Well 1 or Pavia Plant" />
              </FormField>
              <FormField label="Linked Site / Well (pm_locations)">
                <select className="input" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  <option value="">— Optional site link —</option>
                  {facilityLocations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.site_type ?? 'site'})
                    </option>
                  ))}
                </select>
              </FormField>
            </div>

            <div className="grid-3" style={{ gap: 10 }}>
              <FormField label="Water Source Type">
                <select className="input" value={sourceKind} onChange={(e) => setSourceKind(e.target.value as NwrbSourceKind)}>
                  <option value="groundwater">Groundwater (Well)</option>
                  <option value="surfacewater">Surfacewater (Plant / Intake)</option>
                </select>
              </FormField>
              <FormField label="Permit Classification">
                <select className="input" value={permitType} onChange={(e) => setPermitType(e.target.value as NwrbPermitType)}>
                  <option value="water_permit">Water Permit No.</option>
                  <option value="conditional_water_permit">Conditional Water Permit No.</option>
                </select>
              </FormField>
              <FormField label="Permit No.">
                <input className="input" value={permitNo} onChange={(e) => setPermitNo(e.target.value)} placeholder="e.g. 24681" />
              </FormField>
            </div>

            <div className="grid-3" style={{ gap: 10 }}>
              <FormField label="Purpose">
                <input className="input" value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Domestic / Municipal" />
              </FormField>
              <FormField label="Amount of Water Granted (lps)">
                <input className="input" type="number" step="0.01" min="0" value={grantedLps} onChange={(e) => setGrantedLps(e.target.value)} placeholder="e.g. 12.5" />
              </FormField>
              <FormField label="Date Issued">
                <input className="input" type="date" value={dateIssued} onChange={(e) => setDateIssued(e.target.value)} />
              </FormField>
            </div>

            <FormField label="Location of Source">
              <input className="input" value={sourceLocation} onChange={(e) => setSourceLocation(e.target.value)} placeholder="Barangay, Municipality, Province" />
            </FormField>

            <div className="grid-3" style={{ gap: 10 }}>
              <FormField label="NWRB Tag No.">
                <input className="input" value={nwrbTagNo} onChange={(e) => setNwrbTagNo(e.target.value)} />
              </FormField>
              <FormField label="Latitude">
                <input className="input" value={latitude} onChange={(e) => setLatitude(e.target.value)} placeholder="e.g. 10.7751" />
              </FormField>
              <FormField label="Longitude">
                <input className="input" value={longitude} onChange={(e) => setLongitude(e.target.value)} placeholder="e.g. 122.5441" />
              </FormField>
            </div>

            <div className="field-subpanel stack-xs">
              <strong className="text-sm">Measuring Device (Production Meter / Flow Meter)</strong>
              <div className="grid-3" style={{ gap: 10 }}>
                <FormField label="Brand">
                  <input className="input" value={meterBrand} onChange={(e) => setMeterBrand(e.target.value)} />
                </FormField>
                <FormField label="Serial No.">
                  <input className="input" value={meterSerial} onChange={(e) => setMeterSerial(e.target.value)} />
                </FormField>
                <FormField label="Size">
                  <input className="input" value={meterSize} onChange={(e) => setMeterSize(e.target.value)} placeholder='e.g. 4"' />
                </FormField>
              </div>
              <div className="grid-3" style={{ gap: 10 }}>
                <FormField label="Is the Meter Tested?">
                  <select className="input" value={isTested} onChange={(e) => setIsTested(e.target.value as 'unknown' | 'yes' | 'no')}>
                    <option value="unknown">Not specified</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </FormField>
                <FormField label="Test Result">
                  <input className="input" value={testResult} onChange={(e) => setTestResult(e.target.value)} placeholder="Passed / Accuracy %" />
                </FormField>
                <FormField label="Date Tested">
                  <input className="input" type="date" value={dateTested} onChange={(e) => setDateTested(e.target.value)} />
                </FormField>
              </div>
              <FormField label="Name & Address of Testing Laboratory">
                <input className="input" value={testingLab} onChange={(e) => setTestingLab(e.target.value)} />
              </FormField>
            </div>

            <div className="form-grid-sm">
              <FormField label="Pavia Daily Reading Auto-Sync Column (optional)">
                <select className="input" value={paviaCol} onChange={(e) => setPaviaCol(e.target.value as NwrbPaviaMeterColumn | '')}>
                  <option value="">None (Manual / Field Log entry)</option>
                  <option value="intake_raw_m3">Intake Raw Water (intake_raw_m3)</option>
                  <option value="pre_mmf_m3">Pre-MMF Water (pre_mmf_m3)</option>
                  <option value="distribution_m3">Distribution Mother Meter (distribution_m3)</option>
                </select>
              </FormField>
              {profiles.length > 0 || sourceProfileId ? (
                <FormField label="Permittee profile">
                  <select className="input" value={sourceProfileId} onChange={(e) => setSourceProfileId(e.target.value)}>
                    <option value="">Default profile — {permittee.permittee_name || 'not set'}</option>
                    {profiles.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.profile_name} — {x.permittee_name || 'permittee not set'}
                      </option>
                    ))}
                  </select>
                </FormField>
              ) : null}
              <FormField label="Permittee name override (optional, this source only)">
                <input className="input" value={permitteeOverride} onChange={(e) => setPermitteeOverride(e.target.value)} placeholder="Leave blank to use the profile's permittee name" />
              </FormField>
            </div>

            <label className="row-xs" style={{ gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              <span>Source active in quarterly extraction matrix</span>
            </label>
          </div>
        )}
      </div>
    </Modal>
  );
}
