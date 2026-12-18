'use client';

import { useRef, useState, type RefObject } from 'react';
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
  return p.open ? <OpenDrawer {...p} /> : null;
}

function OpenDrawer(p: NavMobileDrawerProps) {
  const filterRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLowerCase();
  const sections = p.drawerSections.map(section => ({
    ...section,
    items: section.items.filter(item =>
      [section.title, item.label, item.matchPath].some(text => text.toLowerCase().includes(query))
    ),
  })).filter(section => section.items.length > 0);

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
            <div className="row-wrap drawer-identity">
              <span className={`workspace-pill${p.workspaceMode === 'field' ? ' is-field' : ''}`}>
                {p.workspaceLabel}
              </span>
              <span className="text-secondary-xs font-bold drawer-role">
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

        <div className="drawer-filter">
          <input ref={filterRef} type="search" className="input" aria-label="Filter pages" placeholder="Find a page"
            value={filter} onChange={event => setFilter(event.target.value)} />
          {filter && <button className="btn" type="button" onClick={() => { setFilter(''); filterRef.current?.focus(); }}>Clear</button>}
        </div>
        {sections.length === 0 && <p role="status">No matching pages. Try another name.</p>}
        {sections.map((section) => (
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
                    <span className="drawer-link-label"><NavIcon name={item.icon ?? 'schedule'} />{item.label}</span>{' '}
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
              <span className="text-secondary-xs font-bold truncate drawer-app-name">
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

        <div className="drawer-sign-out">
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
