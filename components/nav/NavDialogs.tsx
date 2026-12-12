'use client';

import type { FormEvent } from 'react';
import CommandPalette from '@/components/CommandPalette';
import SignaturePadModal from '@/components/SignaturePadModal';
import { FormField, Modal } from '@/components/ui';
import { describeSignOutOfflineWarning, type OfflineWorkSummary } from '@/lib/offline-queue';

export interface NavDialogsProps {
  hasUser?: boolean;
  role: string;
  isAdmin: boolean;
  canEdit: boolean;
  canApprove: boolean;
  canGenerate: boolean;
  canVerifyActivity: boolean;
  editingTitle: boolean;
  savingTitle: boolean;
  appTitle: string;
  orgName: string;
  titleErr: string;
  signOutConfirmSummary: OfflineWorkSummary | null;
  signingOut: boolean;
  paletteOpen: boolean;
  signatureModalOpen: boolean;
  mySignature: string | null;
  onChangeAppTitle: (val: string) => void;
  onChangeOrgName: (val: string) => void;
  onCloseEditingTitle: () => void;
  onSaveBranding: (e: FormEvent) => void;
  onCloseSignOutConfirm: () => void;
  onExecuteSignOut: () => void;
  onClosePalette: () => void;
  onCloseSignature: () => void;
  onSavedSignature: (sig: string | null) => void;
}

export function NavDialogs(p: NavDialogsProps) {
  return (
    <>
      <Modal
        open={p.editingTitle}
        onClose={() => !p.savingTitle && p.onCloseEditingTitle()}
        asForm
        onSubmit={p.onSaveBranding}
        size="sm"
        busy={p.savingTitle}
        titleId="brand-dialog-title"
        title="Edit App Title & Organization"
        footer={
          <>
            <button type="button" className="btn" onClick={p.onCloseEditingTitle} disabled={p.savingTitle}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={p.savingTitle}>
              {p.savingTitle ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <FormField label="App Title">
          <input className="input" value={p.appTitle} onChange={(e) => p.onChangeAppTitle(e.target.value)} required disabled={p.savingTitle} />
        </FormField>
        <FormField label="Organization Name">
          <input className="input" value={p.orgName} onChange={(e) => p.onChangeOrgName(e.target.value)} required disabled={p.savingTitle} />
        </FormField>
        {p.titleErr && (
          <p role="alert" className="field-error u-margin-0">
            {p.titleErr}
          </p>
        )}
      </Modal>

      <Modal
        open={p.signOutConfirmSummary !== null}
        onClose={() => !p.signingOut && p.onCloseSignOutConfirm()}
        size="sm"
        busy={p.signingOut}
        titleId="signout-offline-title"
        title="Unsaved offline work on this device"
        footer={
          <>
            <button type="button" className="btn" disabled={p.signingOut} onClick={p.onCloseSignOutConfirm}>
              Stay signed in
            </button>
            <button
              type="button"
              className="btn btn-danger-soft"
              disabled={p.signingOut}
              onClick={p.onExecuteSignOut}
            >
              {p.signingOut ? 'Signing out…' : 'Discard offline work & Sign out'}
            </button>
          </>
        }
      >
        <p className="text-secondary-sm" style={{ margin: 0, lineHeight: 1.45 }}>
          {p.signOutConfirmSummary !== null ? describeSignOutOfflineWarning(p.signOutConfirmSummary) : ''}
        </p>
      </Modal>

      {p.hasUser && (
        <CommandPalette
          open={p.paletteOpen}
          onClose={p.onClosePalette}
          role={p.role}
          isAdmin={p.isAdmin}
          canEdit={p.canEdit}
          canApprove={p.canApprove}
          canGenerate={p.canGenerate}
          canVerifyActivity={p.canVerifyActivity}
        />
      )}

      {p.hasUser && (
        <SignaturePadModal
          open={p.signatureModalOpen}
          initialSignature={p.mySignature}
          saveToProfile
          onClose={p.onCloseSignature}
          onSaved={p.onSavedSignature}
        />
      )}
    </>
  );
}
