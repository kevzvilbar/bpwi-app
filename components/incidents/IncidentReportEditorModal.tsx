'use client';

import { useEffect, useState } from 'react';
import {
  INCIDENT_DEFAULT_LOCATION,
  INCIDENT_MAX_PHOTOS,
  INCIDENT_SECTIONS,
  buildDefaultIncidentDraft,
  composeLocationWithSite,
  draftFromIncidentRow,
  validateIncidentForSubmit,
  type IncidentHeadOption,
  type IncidentOperatorOption,
  type IncidentReportDraftInput,
  type IncidentReportRow,
} from '@/lib/incident-reports';
import { AlertBanner, FormField, Modal } from '@/components/ui';
import IncidentPhotoUploader from '@/components/incidents/IncidentPhotoUploader';

export interface IncidentReportEditorModalProps {
  open: boolean;
  editingRow: IncidentReportRow | null;
  today: string;
  userName: string;
  userJobTitle?: string | null;
  operatorId: string | null;
  mySignature: string | null;
  operators: readonly IncidentOperatorOption[];
  heads: readonly IncidentHeadOption[];
  sites: readonly string[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onOpenSignature: () => void;
  onUploadPhoto: (file: File) => Promise<{ url: string; storagePath: string | null; error?: string }>;
  onCleanupPhotos: (paths: readonly string[]) => Promise<void>;
  onSave: (draft: IncidentReportDraftInput, targetStatus: 'draft' | 'submitted' | 'returned') => Promise<void>;
}

export default function IncidentReportEditorModal({
  open,
  editingRow,
  today,
  userName,
  userJobTitle,
  operatorId,
  mySignature,
  operators,
  heads,
  sites,
  busy,
  error,
  onClose,
  onOpenSignature,
  onUploadPhoto,
  onCleanupPhotos,
  onSave,
}: IncidentReportEditorModalProps) {
  const [draft, setDraft] = useState<IncidentReportDraftInput>(() =>
    buildDefaultIncidentDraft({ today, userName, userJobTitle, operatorId, operators, heads }),
  );
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<keyof IncidentReportDraftInput, string>>>({});
  const [formNotice, setFormNotice] = useState('');
  const [uploading, setUploading] = useState(false);
  const [rosterPick, setRosterPick] = useState('');
  const [newlyUploadedPaths, setNewlyUploadedPaths] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    setFormNotice('');
    setRosterPick('');
    setNewlyUploadedPaths([]);
    if (editingRow) {
      setDraft(draftFromIncidentRow(editingRow));
    } else {
      const nowTime = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Manila',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date());
      setDraft(buildDefaultIncidentDraft({ today, nowTime, userName, userJobTitle, operatorId, operators, heads }));
    }
  }, [open, editingRow, today, userName, userJobTitle, operatorId, operators, heads]);

  if (!open) return null;

  const isReturned = editingRow?.status === 'returned';
  const isNoted = editingRow?.status === 'noted';

  function updateField<K extends keyof IncidentReportDraftInput>(key: K, value: IncidentReportDraftInput[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
  }

  function handleAddRosterEmployee(opId: string) {
    if (!opId) return;
    const op = operators.find((o) => o.id === opId);
    setRosterPick('');
    if (!op) return;

    setDraft((prev) => {
      const nextIds = prev.involved_operator_ids.includes(op.id)
        ? prev.involved_operator_ids
        : [...prev.involved_operator_ids, op.id];
      const existingNames = prev.involved_employees
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const alreadyNamed = existingNames.some((n) => n.toLowerCase() === op.full_name.toLowerCase());
      const nextNames = alreadyNamed ? prev.involved_employees : [...existingNames, op.full_name].join(', ');
      const nextPos = prev.position.trim() || op.position || '';
      const nextDept = prev.division_dept.trim() || op.default_station || 'Operations';
      const superior = !prev.assigned_superior_id && op.department_head_id
        ? heads.find((h) => h.id === op.department_head_id) ?? null
        : null;

      return {
        ...prev,
        involved_operator_ids: nextIds,
        involved_employees: nextNames,
        position: nextPos,
        division_dept: nextDept,
        assigned_superior_id: prev.assigned_superior_id ?? superior?.id ?? null,
        immediate_superior: prev.immediate_superior.trim() || superior?.full_name || '',
      };
    });
    setFieldErrors((prev) => ({ ...prev, involved_employees: undefined }));
  }

  function handleRemoveRosterEmployee(opId: string) {
    const op = operators.find((o) => o.id === opId);
    setDraft((prev) => {
      const nextIds = prev.involved_operator_ids.filter((id) => id !== opId);
      let nextNames = prev.involved_employees;
      if (op) {
        const filtered = prev.involved_employees
          .split(',')
          .map((s) => s.trim())
          .filter((n) => n && n.toLowerCase() !== op.full_name.toLowerCase());
        nextNames = filtered.join(', ');
      }
      return { ...prev, involved_operator_ids: nextIds, involved_employees: nextNames };
    });
  }

  function handleSiteChange(siteValue: string) {
    const nextSite = siteValue.trim() || null;
    setDraft((prev) => ({
      ...prev,
      site_or_well: nextSite,
      location: nextSite ? composeLocationWithSite(nextSite) : INCIDENT_DEFAULT_LOCATION,
    }));
  }

  function handleSuperiorSelect(headId: string) {
    const found = heads.find((h) => h.id === headId) ?? null;
    setDraft((prev) => ({
      ...prev,
      assigned_superior_id: found?.id ?? null,
      immediate_superior: found ? found.full_name : prev.immediate_superior,
    }));
  }

  async function handlePhotoFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setFormNotice('');
    const remaining = INCIDENT_MAX_PHOTOS - draft.photo_urls.length;
    if (remaining <= 0) {
      setFormNotice(`You can attach up to ${INCIDENT_MAX_PHOTOS} photos per incident report.`);
      return;
    }

    const picked = Array.from(files).slice(0, remaining);
    setUploading(true);
    try {
      const addedUrls: string[] = [];
      const addedPaths: string[] = [];
      for (const file of picked) {
        if (!file.type.startsWith('image/')) {
          setFormNotice('Only image files (JPG, PNG, WebP) can be attached.');
          continue;
        }
        const res = await onUploadPhoto(file);
        if (res.error || !res.storagePath) {
          setFormNotice(res.error || 'Could not upload photo.');
        } else {
          addedUrls.push(res.url);
          addedPaths.push(res.storagePath);
        }
      }
      if (addedUrls.length > 0) {
        setDraft((prev) => ({
          ...prev,
          photo_urls: [...prev.photo_urls, ...addedUrls].slice(0, INCIDENT_MAX_PHOTOS),
          photo_storage_paths: [...prev.photo_storage_paths, ...addedPaths].slice(0, INCIDENT_MAX_PHOTOS),
        }));
        setNewlyUploadedPaths((prev) => [...prev, ...addedPaths]);
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleRemovePhoto(index: number) {
    const removedPath = draft.photo_storage_paths[index];
    setDraft((prev) => ({
      ...prev,
      photo_urls: prev.photo_urls.filter((_, idx) => idx !== index),
      photo_storage_paths: prev.photo_storage_paths.filter((_, idx) => idx !== index),
    }));
    if (removedPath && newlyUploadedPaths.includes(removedPath)) {
      setNewlyUploadedPaths((prev) => prev.filter((p) => p !== removedPath));
      await onCleanupPhotos([removedPath]);
    }
  }

  async function handleClose() {
    if (busy || uploading) return;
    if (newlyUploadedPaths.length > 0) {
      await onCleanupPhotos(newlyUploadedPaths);
    }
    onClose();
  }

  async function handleAction(targetStatus: 'draft' | 'submitted' | 'returned') {
    setFormNotice('');
    if (targetStatus === 'submitted') {
      const check = validateIncidentForSubmit(draft);
      if (!check.valid) {
        setFieldErrors(check.errors);
        setFormNotice(check.summary);
        return;
      }
    }
    await onSave(draft, targetStatus);
  }

  return (
    <Modal
      open={open}
      onClose={() => void handleClose()}
      title={editingRow ? (isNoted ? 'Edit Noted Incident Report' : isReturned ? 'Revise Incident Report' : 'Edit Incident Report Draft') : 'New Incident Report'}
      subtitle="BPHRD-F-0043 · Complete the sections below, save a draft, or submit for Head/Admin noting."
      titleId="incident-editor-modal-title"
      size="lg"
      busy={busy || uploading}
      footer={
        <div className="inc-footer-split">
          <button type="button" className="btn" disabled={busy || uploading} onClick={() => void handleClose()}>Cancel</button>
          <div className="inc-footer-actions">
            {!isNoted && (
              <button type="button" className="btn" disabled={busy || uploading} onClick={() => void handleAction(isReturned ? 'returned' : 'draft')}>
                {busy ? 'Saving…' : isReturned ? 'Save Changes' : 'Save Draft'}
              </button>
            )}
            <button type="button" className="btn btn-primary" disabled={busy || uploading} onClick={() => void handleAction('submitted')}>
              {busy ? 'Submitting…' : isNoted ? 'Save & Resubmit for Noting' : isReturned ? 'Resubmit Report' : 'Submit Report'}
            </button>
          </div>
        </div>
      }
    >
      <div className="inc-editor-stack">
        {isNoted && (
          <AlertBanner tone="warn">
            <strong>This report was already noted.</strong> Saving your changes sends it back to{' '}
            <strong>Pending Note</strong> and removes the head&apos;s noted signature; a Department Head or Admin
            must note it again.
          </AlertBanner>
        )}

        {isReturned && editingRow?.return_note && (
          <AlertBanner tone="warn">
            <strong>Returned for revision:</strong> {editingRow.return_note}
          </AlertBanner>
        )}

        {(error || formNotice) && <AlertBanner tone="danger">{error || formNotice}</AlertBanner>}

        <div className="inc-editor-grid-2">
          <div className="field-group">
            <label htmlFor="inc-involved-employees" className="field-label">
              <span>Name of Involved Employees *</span>
            </label>
            <input
              id="inc-involved-employees"
              className="input"
              value={draft.involved_employees}
              disabled={busy}
              placeholder="e.g. Juan Dela Cruz, Pedro Santos"
              onChange={(e) => updateField('involved_employees', e.target.value)}
            />
            {operators.length > 0 && (
              <div className="inc-roster-bar">
                <select
                  aria-label="Add employee from active roster"
                  className="input inc-roster-select"
                  value={rosterPick}
                  disabled={busy}
                  onChange={(e) => handleAddRosterEmployee(e.target.value)}
                >
                  <option value="">+ Add from roster…</option>
                  {operators.map((op) => (
                    <option key={op.id} value={op.id}>
                      {op.full_name}
                      {op.position ? ` (${op.position})` : ''}
                    </option>
                  ))}
                </select>
                {draft.involved_operator_ids.map((id) => {
                  const op = operators.find((o) => o.id === id);
                  if (!op) return null;
                  return (
                    <span key={id} className="inc-roster-pill">
                      <span>{op.full_name}</span>
                      <button
                        type="button"
                        className="inc-roster-pill-x"
                        aria-label={`Remove ${op.full_name}`}
                        onClick={() => handleRemoveRosterEmployee(id)}
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
            {fieldErrors.involved_employees && (
              <span className="field-error">{fieldErrors.involved_employees}</span>
            )}
          </div>

          <FormField label="Position">
            <input
              id="inc-position"
              className="input"
              value={draft.position}
              disabled={busy}
              placeholder="e.g. Plant Operator / Technician"
              onChange={(e) => updateField('position', e.target.value)}
            />
          </FormField>
        </div>

        <div className="inc-editor-grid-2">
          <FormField label="Div. / Dept">
            <input
              id="inc-div-dept"
              className="input"
              value={draft.division_dept}
              disabled={busy}
              placeholder="e.g. Plant Operations / Field Operations"
              onChange={(e) => updateField('division_dept', e.target.value)}
            />
          </FormField>

          <div className="field-group">
            <label htmlFor="inc-superior-select" className="field-label">
              <span>Immediate Superior</span>
            </label>
            <div className="inc-editor-grid-2">
              <select
                id="inc-superior-select"
                aria-label="Select immediate superior"
                className="input"
                value={draft.assigned_superior_id ?? ''}
                disabled={busy}
                onChange={(e) => handleSuperiorSelect(e.target.value)}
              >
                <option value="">Select superior…</option>
                {heads.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.full_name}
                  </option>
                ))}
              </select>
              <input
                aria-label="Immediate superior printed name"
                className="input"
                value={draft.immediate_superior}
                disabled={busy}
                placeholder="Printed superior name"
                onChange={(e) => updateField('immediate_superior', e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="inc-editor-grid-2">
          <FormField label="Site / Well (Optional)">
            <select id="inc-site-picker" className="input" value={draft.site_or_well ?? ''} disabled={busy} onChange={(e) => handleSiteChange(e.target.value)}>
              <option value="">General / No specific site</option>
              {sites.map((site) => (<option key={site} value={site}>{site}</option>))}
            </select>
          </FormField>

          <FormField label="Prepared By (Printed Name)">
            <input id="inc-prepared-name" className="input" value={draft.prepared_by_name} disabled={busy} placeholder="Full printed name on form" onChange={(e) => updateField('prepared_by_name', e.target.value)} />
          </FormField>
        </div>

        <div className="inc-editor-grid-3">
          <FormField label="Location (Printed on Form)">
            <input id="inc-location" className="input" value={draft.location} disabled={busy} placeholder={INCIDENT_DEFAULT_LOCATION} onChange={(e) => updateField('location', e.target.value)} />
          </FormField>

          <FormField label="Date *" error={fieldErrors.incident_date}>
            <input id="inc-date" type="date" className="input" value={draft.incident_date} disabled={busy} onChange={(e) => updateField('incident_date', e.target.value)} />
          </FormField>

          <FormField label="Time">
            <input id="inc-time" type="time" className="input" value={draft.incident_time} disabled={busy} onChange={(e) => updateField('incident_time', e.target.value)} />
          </FormField>
        </div>

        {INCIDENT_SECTIONS.map((sec) => (
          <FormField key={sec.key} label={`${sec.label.replace(/:$/, '')}${sec.required ? ' *' : ''}`} hint={sec.prompt} error={fieldErrors[sec.key]}>
            <textarea
              id={`inc-${sec.key}`}
              className={`input inc-textarea${sec.key === 'incident_details' ? ' inc-textarea-lg' : ''}`}
              value={draft[sec.key]}
              disabled={busy}
              placeholder={sec.placeholder}
              onChange={(e) => updateField(sec.key, e.target.value)}
            />
          </FormField>
        ))}

        <IncidentPhotoUploader
          photoUrls={draft.photo_urls}
          photoStoragePaths={draft.photo_storage_paths}
          busy={busy}
          uploading={uploading}
          onFilesSelected={(files) => void handlePhotoFiles(files)}
          onRemovePhoto={(idx) => void handleRemovePhoto(idx)}
        />

        <div className="inc-sig-strip">
          <div className="inc-sig-preview-row">
            {mySignature && (
              <div className="inc-sig-mini-box">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mySignature} alt="Saved Prepared By signature" className="inc-sig-mini-img" />
              </div>
            )}
            <div>
              <div className="font-bold text-xs">
                {mySignature ? 'Prepared By signature ready' : 'No saved digital signature yet'}
              </div>
              <div className="text-secondary-xs">
                {mySignature
                  ? 'Stamped automatically from your private signature vault on submit.'
                  : 'Submit with printed name only, or set your signature now for BPHRD-F-0043.'}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-sm" disabled={busy} onClick={onOpenSignature}>
            {mySignature ? 'Update Signature' : 'Set Signature'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
