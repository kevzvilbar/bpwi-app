'use client';

import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import { isMissingSignatureSchemaError } from '@/lib/signature-utils';
import SignatureCaptureControl from '@/components/SignatureCaptureControl';
import { AlertBanner, Modal } from '@/components/ui';

export const USER_SIGNATURE_UPDATED_EVENT = 'bpwi-user-signature-updated';

export interface SignaturePadModalProps {
  open: boolean;
  initialSignature?: string | null;
  title?: string;
  subtitle?: string;
  /** When true, saves directly to the user's profile via `save_my_signature`. */
  saveToProfile?: boolean;
  /** When false and `allowSaveToProfileToggle` is true, lets caller attach one-off or also save to profile. */
  allowSaveToProfileToggle?: boolean;
  onClose: () => void;
  onSaved: (nextSignature: string | null) => void;
}

/**
 * Reusable modal to draw or upload a signature, either saving to the user's profile
 * or attaching/overriding on a specific report.
 */
export default function SignaturePadModal({
  open,
  initialSignature = null,
  title = 'My Digital Signature',
  subtitle = 'Used when submitting or verifying Accomplishment Reports, Activity Logs, and Job Reports.',
  saveToProfile = true,
  allowSaveToProfileToggle = false,
  onClose,
  onSaved,
}: SignaturePadModalProps) {
  const [draft, setDraft] = useState<string | null>(initialSignature ?? null);
  const [alsoSaveProfile, setAlsoSaveProfile] = useState(saveToProfile);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setDraft(initialSignature ?? null);
    setAlsoSaveProfile(saveToProfile);
    setErr('');
  }, [open, initialSignature, saveToProfile]);

  if (!open) return null;

  async function handleConfirm() {
    setErr('');
    const shouldSaveProfile = saveToProfile || alsoSaveProfile;
    if (shouldSaveProfile) {
      setBusy(true);
      try {
        const { error } = await supabaseBrowser().rpc('save_my_signature', {
          p_signature_data: draft,
        });
        if (error) {
          if (isMissingSignatureSchemaError(error)) {
            setErr('Apply migrations 058 and 059 (059_server_bound_signatures_and_private_table.sql) in Supabase first to save profile signatures.');
          } else {
            setErr(error.message);
          }
          setBusy(false);
          return;
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(USER_SIGNATURE_UPDATED_EVENT, { detail: draft ?? null }));
        }
      } catch (ex: unknown) {
        setErr(getErrorMessage(ex, 'Failed to save signature.'));
        setBusy(false);
        return;
      } finally {
        setBusy(false);
      }
    }
    onSaved(draft ?? null);
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      titleId="signature-pad-modal-title"
      subtitle={subtitle}
      size="sm"
      busy={busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => void handleConfirm()}
          >
            {busy ? 'Saving…' : draft ? 'Save Signature' : saveToProfile ? 'Save (No Signature)' : 'Remove Signature'}
          </button>
        </>
      }
    >
      <div className="stack-sm">
        {err && <AlertBanner tone="danger">{err}</AlertBanner>}

        <SignatureCaptureControl value={draft} onChange={setDraft} disabled={busy} />

        {!saveToProfile && allowSaveToProfileToggle && (
          <label className="row-xs text-xs font-bold" style={{ gap: 6 }}>
            <input
              type="checkbox"
              checked={alsoSaveProfile}
              disabled={busy}
              onChange={(e) => setAlsoSaveProfile(e.target.checked)}
            />
            <span>Also save as my default profile signature for future reports</span>
          </label>
        )}
      </div>
    </Modal>
  );
}
