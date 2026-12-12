'use client';

import type { RefObject } from 'react';
import Link from 'next/link';
import NavIcon from '@/components/NavIcon';
import { isDrawerItemActive, type DrawerSection, type WorkspaceMode } from '@/lib/navigation';
import { OPEN_INSTALL_EVENT } from '@/lib/pwa-install';

export interface NavMobileDrawerProps {
  open: boolean;
  userName: string;
  workspaceMode: WorkspaceMode;
  workspaceLabel: string;
  roleLabel: string;
  path: string;
  activeTab: string | null;
  drawerSections: DrawerSection[];
  isAdmin: boolean;
  orgId: string;
  hasUser?: boolean;
  displayAppTitle: string;
  mySignature: string | null;
  dark: boolean;
  highContrast: boolean;
  isStandalone: boolean;
  signingOut: boolean;
  closeBtnRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSelectTab: (tab: string) => void;
  onEditBranding: () => void;
  onOpenSignature: () => void;
  onToggleDark: () => void;
  onToggleContrast: () => void;
  onSignOut: () => void;
}

export function NavMobileDrawer(p: NavMobileDrawerProps) {
  if (!p.open) return null;

  return (
    <div className="drawer-overlay no-print" onClick={p.onClose}>
      <aside
        className="drawer-panel"
        role="dialog"
        aria-modal="true"
        aria-label="App menu"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header">
          <div className="u-min-width-0">
            <div className="font-bold u-font-size-15px">{p.userName || 'BPWI User'}</div>
            <div className="row-wrap" style={{ gap: 6, marginTop: 3 }}>
              <span className={`workspace-pill${p.workspaceMode === 'field' ? ' is-field' : ''}`}>
                {p.workspaceLabel}
              </span>
              <span className="text-secondary-xs font-bold" style={{ textTransform: 'uppercase' }}>
                {p.roleLabel}
              </span>
            </div>
          </div>
          <button
            ref={p.closeBtnRef}
            className="btn"
            onClick={p.onClose}
            aria-label="Close menu"
          >
            <NavIcon name="close" />
          </button>
        </div>

        {p.drawerSections.map((section) => (
          <div key={section.id} className="drawer-section">
            <div className="drawer-section-label">{section.title}</div>
            <div className="drawer-nav-list">
              {section.items.map((item) => {
                const isActive = isDrawerItemActive(item, p.path, p.activeTab);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    className="drawer-nav-link"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => {
                      p.onClose();
                      if (item.matchTab) p.onSelectTab(item.matchTab);
                    }}
                  >
                    <span>{item.label}</span>
                    {(item.badgeCount ?? 0) > 0 && (
                      <span className={`drawer-badge${item.badgeTone === 'alert' ? ' is-alert' : ''}`}>
                        {item.badgeCount} pending
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}

        <div className="drawer-section-label u-margin-top-6px">
          Account &amp; Appearance
        </div>
        <div className="stack-sm">
          {p.isAdmin && p.orgId && (
            <button
              type="button"
              className="btn row-between"
              onClick={p.onEditBranding}
            >
              <span>Edit App Title &amp; Company</span>
              <span className="text-secondary-xs font-bold truncate" style={{ maxWidth: 110 }}>
                {p.displayAppTitle}
              </span>
            </button>
          )}
          {p.hasUser && (
            <button
              type="button"
              className="btn row-between"
              onClick={p.onOpenSignature}
            >
              <span>My Signature</span>
              <b>{p.mySignature ? 'Saved' : 'Set'}</b>
            </button>
          )}
          <button className="btn row-between" onClick={p.onToggleDark}>
            <span>Dark mode</span>
            <b>{p.dark ? 'ON' : 'OFF'}</b>
          </button>
          <button className="btn row-between" onClick={p.onToggleContrast}>
            <span>High contrast</span>
            <b>{p.highContrast ? 'ON' : 'OFF'}</b>
          </button>
          {!p.isStandalone && (
            <button
              type="button"
              className="btn row-between"
              onClick={() => {
                p.onClose();
                window.dispatchEvent(new Event(OPEN_INSTALL_EVENT));
              }}
            >
              <span>Install on Phone / Device</span>
              <b>+</b>
            </button>
          )}
        </div>

        <div style={{ marginTop: 'auto', borderTop: '1px solid var(--border-light)', paddingTop: 12 }}>
          <button
            className="btn w-full u-color-var-danger"
            disabled={p.signingOut}
            onClick={p.onSignOut}
          >
            {p.signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </aside>
    </div>
  );
}
