'use client';

import type { RefObject } from 'react';
import type { WorkspaceMode } from '@/lib/navigation';
import { OPEN_INSTALL_EVENT } from '@/lib/pwa-install';

export interface NavUserMenuProps {
  userMenuRef: RefObject<HTMLDivElement | null>;
  userMenuOpen: boolean;
  displayUserName: string;
  userInitials: string;
  workspaceMode: WorkspaceMode;
  workspaceLabel: string;
  roleLabel: string;
  canEdit: boolean;
  mySignature: string | null;
  dark: boolean;
  highContrast: boolean;
  isStandalone: boolean;
  signingOut: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onOpenSignature: () => void;
  onToggleDark: () => void;
  onToggleContrast: () => void;
  onSignOut: () => void;
}

export function NavUserMenu(p: NavUserMenuProps) {
  return (
    <div ref={p.userMenuRef} className="ui-dropdown desktop-only">
      <button
        type="button"
        className="btn btn-sm topbar-user-menu-btn"
        aria-haspopup="menu"
        aria-expanded={p.userMenuOpen}
        aria-label={`${p.displayUserName} account menu`}
        onClick={p.onToggleMenu}
      >
        <span className="topbar-user-avatar" aria-hidden="true" data-initials={p.userInitials} />
        <span className="topbar-user-menu-name truncate">{p.displayUserName}</span>
        <span aria-hidden="true" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>▾</span>
      </button>
      {p.userMenuOpen && (
        <div className="card ui-dropdown-menu align-right topbar-user-menu-panel" role="menu">
          <div className="topbar-user-menu-header">
            <div className="font-bold text-sm truncate">{p.displayUserName}</div>
            <div className="row-wrap u-gap-6px-margin-top-4px">
              <span
                className={`topbar-role-pill${
                  p.workspaceMode === 'field' ? ' is-field' : p.canEdit ? ' is-editor' : ''
                }`}
              >
                {p.workspaceMode === 'field' ? 'Field' : p.roleLabel}
              </span>
              <span className="text-secondary-xs">{p.workspaceLabel}</span>
            </div>
          </div>
          <button
            type="button"
            role="menuitem"
            className="ui-dropdown-item row-between"
            onClick={() => {
              p.onCloseMenu();
              p.onOpenSignature();
            }}
          >
            <span>My Signature</span>
            <span className="text-secondary-xs font-bold">{p.mySignature ? 'Saved' : 'Not set'}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="ui-dropdown-item row-between"
            onClick={p.onToggleDark}
          >
            <span>Dark mode</span>
            <span className="text-secondary-xs font-bold">{p.dark ? 'ON' : 'OFF'}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="ui-dropdown-item row-between"
            onClick={p.onToggleContrast}
          >
            <span>High contrast</span>
            <span className="text-secondary-xs font-bold">{p.highContrast ? 'ON' : 'OFF'}</span>
          </button>
          {!p.isStandalone && (
            <button
              type="button"
              role="menuitem"
              className="ui-dropdown-item"
              onClick={() => {
                p.onCloseMenu();
                window.dispatchEvent(new Event(OPEN_INSTALL_EVENT));
              }}
            >
              Install App
            </button>
          )}
          <div style={{ borderTop: '1px solid var(--border-light)', margin: '3px 0' }} />
          <button
            type="button"
            role="menuitem"
            className="ui-dropdown-item is-danger"
            disabled={p.signingOut}
            onClick={() => {
              p.onCloseMenu();
              p.onSignOut();
            }}
          >
            {p.signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}
