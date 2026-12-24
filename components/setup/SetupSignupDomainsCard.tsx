'use client';

import { useState } from 'react';
import Link from 'next/link';
import { saveOrgAllowedSignupDomains } from '@/lib/browser/setup-api';
import { signupDomainsFormSchema, validateWithZod } from '@/lib/form-schemas';
import { SETUP_GROUPS, shouldShowSetupSubTabs, type SetupGroupId, type SetupTabId } from '@/lib/setup-tabs';
import { Badge, Button, PageHeader, SegmentedTabs } from '@/components/ui';

export interface SetupSignupDomainsCardProps {
  orgId: string;
  initialDomains?: string[];
  /** The saved list could not be read, so the field is blank and saving would overwrite it. */
  loadFailed?: boolean;
}

export function SetupSignupDomainsCard(p: SetupSignupDomainsCardProps) {
  const [signupDomainsText, setSignupDomainsText] = useState<string>((p.initialDomains ?? []).join(', '));
  const [signupDomainsBusy, setSignupDomainsBusy] = useState<boolean>(false);
  const [signupDomainsSaved, setSignupDomainsSaved] = useState<boolean>(false);
  const [signupDomainsErr, setSignupDomainsErr] = useState<string>('');

  async function saveSignupDomains() {
    setSignupDomainsErr('');
    setSignupDomainsSaved(false);
    if (p.loadFailed) return;
    const validated = validateWithZod(signupDomainsFormSchema, { raw: signupDomainsText });
    if (!validated.ok) {
      setSignupDomainsErr(validated.error);
      return;
    }
    const deduped = validated.data;
    setSignupDomainsBusy(true);
    const { error } = await saveOrgAllowedSignupDomains(p.orgId, deduped);
    setSignupDomainsBusy(false);
    if (error) {
      setSignupDomainsErr(error);
      return;
    }
    setSignupDomainsText(deduped.join(', '));
    setSignupDomainsSaved(true);
    setTimeout(() => setSignupDomainsSaved(false), 2500);
  }

  return (
    <div className="card x-ae056e">
      <div className="u-5ff2624">
        <strong className="u-font-size-13px">Sign-Up Access &amp; Domain Allowlist</strong>
        <span className="u-567f4b5">
          Optional email domain restriction for single-org self sign-up (leave empty to allow any domain when sign-ups are enabled).
        </span>
      </div>
      <div className="u-1a87edb">
        <input
          className="input x-bec186"
          aria-label="Approved sign-up email domains"
          placeholder="e.g. bpwaterworks.com, partner.org"
          value={signupDomainsText}
          disabled={p.loadFailed}
          onChange={(e) => {
            setSignupDomainsText(e.target.value);
            setSignupDomainsSaved(false);
            if (signupDomainsErr) setSignupDomainsErr('');
          }}
        />
        <button
          type="button"
          className="btn btn-primary"
          disabled={signupDomainsBusy || p.loadFailed}
          onClick={() => void saveSignupDomains()}
        >
          {signupDomainsBusy ? 'Saving…' : signupDomainsSaved ? 'Saved ✓' : 'Save domains'}
        </button>
      </div>
      {p.loadFailed && (
        <div role="alert" className="u-color-var-danger-font-size-12px">
          Could not load the saved domains, so saving is off. Reload to try again.
        </div>
      )}
      {signupDomainsErr && (
        <div role="alert" className="u-color-var-danger-font-size-12px">
          {signupDomainsErr}
        </div>
      )}
      <div className="x-c87c7a">
        Production tip: keep <b>Confirm email</b> enabled in Supabase Auth when using domain allowlists, or disable public sign-ups in Supabase Auth for invite-only access.
      </div>
    </div>
  );
}

export function SetupNavHeader(p: {
  tab: SetupTabId;
  activeGroup: SetupGroupId;
  groupTabIds: readonly SetupTabId[];
  tabLabelById: Record<SetupTabId, string>;
  pendingUsers: number;
  dirtyCount: number;
  msg: string;
  onGroupChange: (next: SetupGroupId) => void;
  onTabChange: (next: SetupTabId) => void;
  onAddOperator: () => void;
}) {
  return (
    <>
      <PageHeader
        title="Operators, Users & Setup"
        subtitle="Manage people, scheduling rules, account access, and audit records."
        actions={
          <div className="row-xs">
            <Link href="/sites?tab=gensets" className="btn btn-sm">
              Sites &amp; Gensets
            </Link>
            {p.tab === 'operators' && (
              <Button variant="add" size="sm" onClick={p.onAddOperator}>
                + Add operator
              </Button>
            )}
          </div>
        }
      />
      <div className="setup-nav-stack">
        <div className="setup-nav-row">
          <div className="mobile-scroll-tabs">
            <SegmentedTabs
              ariaLabel="Setup groups"
              size="sm"
              value={p.activeGroup}
              onChange={p.onGroupChange}
              items={SETUP_GROUPS.map((g) => ({
                id: g.id,
                label: g.id === 'access' && p.pendingUsers > 0 ? `${g.label} (${p.pendingUsers} pending)` : g.label,
              }))}
            />
          </div>
          {p.dirtyCount > 0 && (
            <Badge tone="warn">
              {p.dirtyCount} unsaved {p.dirtyCount === 1 ? 'row' : 'rows'}
            </Badge>
          )}
          {p.msg && (
            <span role="alert" className="setup-error-text">
              {p.msg}
            </span>
          )}
        </div>
        {shouldShowSetupSubTabs(p.groupTabIds) && (
          <div className="mobile-scroll-tabs">
            <SegmentedTabs
              ariaLabel="Setup sections"
              size="sm"
              value={p.tab}
              onChange={p.onTabChange}
              items={p.groupTabIds.map((id) => ({ id, label: p.tabLabelById[id] }))}
            />
          </div>
        )}
      </div>
    </>
  );
}

export function SetupDeleteConfirmModal(p: {
  confirmDel: { table: string; id: string; idx: number; label: string } | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!p.confirmDel) return null;
  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="del-dialog-title"
      onClick={p.onCancel}
    >
      <div className="modal-sheet u-e875932" onClick={(e) => e.stopPropagation()}>
        <h2 id="del-dialog-title" className="u-font-size-16px-margin-0">
          Delete {p.confirmDel.label}?
        </h2>
        <p className="u-4882067">
          {p.confirmDel.table === 'operators'
            ? 'Permanently deletes this operator only if they have no schedule, standby, leave, or request history. Keep them deactivated instead to preserve historical records.'
            : 'Schedule entries using this item may be affected.'}
        </p>
        <div className="u-116a793">
          <button className="btn" onClick={p.onCancel}>
            Cancel
          </button>
          <button className="btn x-fc7b68" onClick={p.onConfirm}>
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
