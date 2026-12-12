'use client';

import Image from 'next/image';
import Link from 'next/link';
import NavIcon from '@/components/NavIcon';
import { isDrawerItemActive, type DrawerSection } from '@/lib/navigation';

export interface NavDesktopSidebarProps {
  sidebarCollapsed: boolean;
  displayAppTitle: string;
  orgName: string;
  orgId: string;
  isAdmin: boolean;
  path: string;
  activeTab: string | null;
  drawerSections: DrawerSection[];
  dark: boolean;
  highContrast: boolean;
  signingOut: boolean;
  onEditBranding: () => void;
  onSelectTab: (tab: string) => void;
  onToggleDark: () => void;
  onToggleContrast: () => void;
  onSignOut: () => void;
}

export function NavDesktopSidebar(p: NavDesktopSidebarProps) {
  return (
    <aside
      className={`app-sidebar no-print${p.sidebarCollapsed ? ' is-collapsed' : ''}`}
      aria-label="Sidebar navigation"
    >
      <div className="sidebar-brand">
        <Image
          src="/bpwi-logo.svg"
          alt="BP Waterworks, Inc."
          width={36}
          height={28}
          unoptimized
          className="topbar-logo"
        />
        {!p.sidebarCollapsed && (
          <div className="sidebar-brand-text">
            <div className="topbar-title-row">
              <span className="topbar-title">{p.displayAppTitle}</span>
              {p.isAdmin && p.orgId && (
                <button
                  type="button"
                  className="topbar-edit-btn"
                  onClick={p.onEditBranding}
                  aria-label="Edit app title and company name"
                  title="Edit title"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                  </svg>
                </button>
              )}
            </div>
            <div className="topbar-subtitle">{p.orgName}</div>
          </div>
        )}
      </div>

      <nav aria-label="Main navigation" className="sidebar-nav">
        {p.drawerSections.map((section) => (
          <div key={section.id} className="sidebar-section">
            {!p.sidebarCollapsed && <div className="sidebar-section-label">{section.title}</div>}
            <div className="sidebar-nav-list">
              {section.items.map((item) => {
                const isActive = isDrawerItemActive(item, p.path, p.activeTab);
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    className="sidebar-link"
                    aria-current={isActive ? 'page' : undefined}
                    title={p.sidebarCollapsed ? item.label : undefined}
                    onClick={() => {
                      if (item.matchTab) p.onSelectTab(item.matchTab);
                    }}
                  >
                    <NavIcon name={item.icon ?? 'schedule'} />
                    {!p.sidebarCollapsed && <span className="sidebar-link-label">{item.label}</span>}
                    {(item.badgeCount ?? 0) > 0 && (
                      <span
                        className={`sidebar-badge${item.badgeTone === 'alert' ? ' is-alert' : ''}`}
                        title={`${item.badgeCount} pending`}
                      >
                        {p.sidebarCollapsed ? item.badgeCount : `${item.badgeCount} pending`}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className="btn btn-sm sidebar-footer-btn"
          onClick={p.onToggleDark}
          title={p.dark ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-pressed={p.dark}
          aria-label={p.sidebarCollapsed ? `Dark mode: ${p.dark ? 'ON' : 'OFF'}` : undefined}
        >
          <NavIcon name={p.dark ? 'sun' : 'moon'} />
          {!p.sidebarCollapsed && <span>Dark mode: {p.dark ? 'ON' : 'OFF'}</span>}
        </button>
        {!p.sidebarCollapsed && (
          <button
            type="button"
            className="btn btn-sm sidebar-footer-btn"
            onClick={p.onToggleContrast}
          >
            <span>High contrast: {p.highContrast ? 'ON' : 'OFF'}</span>
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm sidebar-footer-btn is-signout"
          disabled={p.signingOut}
          title={p.sidebarCollapsed ? 'Sign out' : undefined}
          aria-label="Sign out"
          onClick={p.onSignOut}
        >
          {!p.sidebarCollapsed ? (p.signingOut ? 'Signing out…' : 'Sign out') : '⏻'}
        </button>
      </div>
    </aside>
  );
}
