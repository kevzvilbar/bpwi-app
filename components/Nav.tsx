'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import NotificationBell from '@/components/NotificationBell';
import { clearOfflineQueues, describeSignOutOfflineWarning, getOfflineWorkSummary, type OfflineWorkSummary } from '@/lib/offline-queue';
import { getDocumentTitle } from '@/lib/nav-title';
import {
  getDrawerSections,
  getPrimaryNavItems,
  isDrawerItemActive,
  isPrimaryNavActive,
  NAV_TAB_SYNC_EVENT,
  resolveWorkspaceMode,
  type NavIconName,
} from '@/lib/navigation';
import { OPEN_INSTALL_EVENT } from '@/lib/pwa-install';

function Icon({ name }: { name: NavIconName }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (name) {
    case 'schedule':
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
    case 'tasks':
      return (
        <svg {...common}>
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      );
    case 'activity':
      return (
        <svg {...common}>
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
        </svg>
      );
    case 'pm':
      return (
        <svg {...common}>
          <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
        </svg>
      );
    case 'standby':
      return (
        <svg {...common}>
          <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
        </svg>
      );
    case 'reports':
      return (
        <svg {...common}>
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case 'menu':
      return (
        <svg {...common}>
          <line x1="3" y1="6" x2="21" y2="6" />
          <line x1="3" y1="12" x2="21" y2="12" />
          <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      );
    case 'sun':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      );
    case 'moon':
      return (
        <svg {...common}>
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      );
    default:
      return null;
  }
}

export default function Nav(p: {
  role: string;
  userId?: string;
  userName: string;
  orgId: string;
  orgName: string;
  appTitle: string;
  canEdit: boolean;
  /** Bulk schedule generation (admins and schedulers only). Defaults to canEdit. */
  canGenerate?: boolean;
  canApprove?: boolean;
  canVerifyActivity?: boolean;
  isAdmin: boolean;
  pendingUsersCount?: number;
  pendingRequestsCount?: number;
  pendingReportsCount?: number;
  hasUser?: boolean;
}) {
  const path = usePathname();
  const canGenerate = p.canGenerate ?? p.canEdit;
  const canVerifyActivity = p.canVerifyActivity ?? (p.isAdmin || p.role === 'scheduler' || p.role === 'manager');
  const workspaceMode = resolveWorkspaceMode(p.role);
  const roleLabel = p.role === 'manager' ? 'dept head' : p.role;
  const workspaceLabel = workspaceMode === 'field' ? 'Field Workspace' : 'Operations Hub';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [appTitle, setAppTitle] = useState(p.appTitle);
  const [orgName, setOrgName] = useState(p.orgName);
  const [editingTitle, setEditingTitle] = useState(false);
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleErr, setTitleErr] = useState('');
  const [signOutConfirmSummary, setSignOutConfirmSummary] = useState<OfflineWorkSummary | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [isStandalone, setIsStandalone] = useState(true);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setAppTitle(p.appTitle);
    setOrgName(p.orgName);
  }, [p.appTitle, p.orgName]);

  useEffect(() => {
    document.title = getDocumentTitle(path, orgName, appTitle);
  }, [path, appTitle, orgName]);

  useEffect(() => {
    const savedTheme = localStorage.getItem('bpwi-theme');
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const isDark = savedTheme ? savedTheme === 'dark' : prefersDark;
    const isHc = localStorage.getItem('bpwi-hc') === '1';
    setDark(isDark);
    setHighContrast(isHc);
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
    document.documentElement.dataset.contrast = isHc ? 'high' : 'normal';
    const mediaStandalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
    const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsStandalone(mediaStandalone || iosStandalone);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [path]);

  useEffect(() => {
    const syncTabFromLocation = () => {
      try {
        setActiveTab(new URLSearchParams(window.location.search).get('tab'));
      } catch {
        setActiveTab(null);
      }
    };
    syncTabFromLocation();
    window.addEventListener('popstate', syncTabFromLocation);
    window.addEventListener(NAV_TAB_SYNC_EVENT, syncTabFromLocation);
    return () => {
      window.removeEventListener('popstate', syncTabFromLocation);
      window.removeEventListener(NAV_TAB_SYNC_EVENT, syncTabFromLocation);
    };
  }, [path]);

  useEffect(() => {
    if (!drawerOpen) return;
    closeBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        menuBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  if (path.startsWith('/login')) return null;

  function toggleDark() {
    const next = !dark;
    setDark(next);
    localStorage.setItem('bpwi-theme', next ? 'dark' : 'light');
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
  }

  function toggleContrast() {
    const next = !highContrast;
    setHighContrast(next);
    localStorage.setItem('bpwi-hc', next ? '1' : '0');
    document.documentElement.dataset.contrast = next ? 'high' : 'normal';
  }

  const primaryLinks = getPrimaryNavItems(p.role);
  const drawerSections = getDrawerSections({
    role: p.role,
    isAdmin: p.isAdmin,
    canGenerate,
    canApprove: Boolean(p.canApprove),
    canVerifyActivity,
    pendingUsersCount: p.pendingUsersCount,
    pendingRequestsCount: p.pendingRequestsCount,
    pendingReportsCount: p.pendingReportsCount,
  });

  async function saveBranding(e: React.FormEvent) {
    e.preventDefault();
    if (!p.orgId) return;
    setSavingTitle(true);
    setTitleErr('');
    const nextTitle = appTitle.trim() || 'Operations & Plant Schedule';
    const nextOrg = orgName.trim() || 'BP Waterworks, Inc.';
    const { error } = await supabaseBrowser()
      .from('organizations')
      .update({ app_title: nextTitle, name: nextOrg })
      .eq('id', p.orgId);
    setSavingTitle(false);
    if (error) {
      setTitleErr('Could not save title. Run 005_org_title.sql if not applied yet.');
      return;
    }
    setAppTitle(nextTitle);
    setOrgName(nextOrg);
    setEditingTitle(false);
  }

  async function executeSignOut() {
    setSigningOut(true);
    try {
      await clearOfflineQueues(p.userId);
      await supabaseBrowser().auth.signOut();
      localStorage.removeItem('bpwi-last-sync');
      navigator.serviceWorker?.controller?.postMessage('CLEAR_CACHE');
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      window.location.href = '/login';
    } catch {
      setSigningOut(false);
    }
  }

  async function handleSignOutClick() {
    const summary = await getOfflineWorkSummary(p.userId);
    if (summary.total > 0) {
      setDrawerOpen(false);
      setSignOutConfirmSummary(summary);
      return;
    }
    await executeSignOut();
  }

  return (
    <>
      <header className="app-topbar no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
          <Image
            src="/bpwi-logo.svg"
            alt="BP Waterworks, Inc."
            width={42}
            height={32}
            unoptimized
            style={{
              objectFit: 'contain',
              flexShrink: 0,
            }}
          />
          <div style={{ minWidth: 0, flex: '1 1 auto', overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
              <span style={{ fontSize: 14, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{appTitle}</span>
              {p.isAdmin && p.orgId && (
                <button
                  type="button"
                  className="topbar-edit-btn"
                  onClick={() => {
                    setTitleErr('');
                    setEditingTitle(true);
                  }}
                  aria-label="Edit app title and company name"
                  title="Edit title"
                  style={{ padding: '3px 5px' }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                  </svg>
                </button>
              )}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{orgName}</div>
          </div>
        </div>

        <nav aria-label="Main navigation" className="desktop-nav">
          {primaryLinks.map((l) => {
            const on = isPrimaryNavActive(l, path);
            const showReportsBadge = l.badgeKey === 'pendingReports' && (p.pendingReportsCount ?? 0) > 0;
            return (
              <Link
                key={l.id}
                href={l.href}
                className="desktop-nav-link"
                aria-current={on ? 'page' : undefined}
              >
                <Icon name={l.icon} />
                <span>{l.label}</span>
                {showReportsBadge && (
                  <span
                    style={{
                      background: on ? 'var(--surface)' : 'var(--status-pending)',
                      color: on ? 'var(--text)' : 'var(--badge-fg)',
                      borderRadius: 999,
                      padding: '1px 6px',
                      fontSize: 10,
                      fontWeight: 800,
                      lineHeight: 1.3,
                    }}
                    title={`${p.pendingReportsCount} submitted accomplishment report(s) pending review`}
                  >
                    {p.pendingReportsCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {workspaceMode === 'ops' && (
            <Link
              href="/inventory"
              className={`btn btn-sm desktop-only${path.startsWith('/inventory') ? ' btn-primary' : ''}`}
              style={{ textDecoration: 'none', whiteSpace: 'nowrap' }}
            >
              Inventory
            </Link>
          )}
          {(p.canApprove || p.role === 'manager') && (
            <Link
              href="/requests"
              className={`btn btn-sm desktop-only${path.startsWith('/requests') ? ' btn-primary' : ''}`}
              style={{ textDecoration: 'none', whiteSpace: 'nowrap' }}
            >
              <span>Requests</span>
              {(p.pendingRequestsCount ?? 0) > 0 && (
                <span
                  style={{
                    background: 'var(--status-pending)',
                    color: 'var(--badge-fg)',
                    borderRadius: 999,
                    padding: '1px 5px',
                    fontSize: 10,
                    fontWeight: 800,
                    lineHeight: 1.2,
                  }}
                >
                  {p.pendingRequestsCount}
                </span>
              )}
            </Link>
          )}
          <span
            className="desktop-only"
            style={{
              fontSize: 11,
              fontWeight: 700,
              padding: '2px 8px',
              borderRadius: 999,
              background: workspaceMode === 'field' ? 'var(--ok-bg)' : p.canEdit ? 'var(--info-bg)' : 'var(--surface-muted)',
              color: workspaceMode === 'field' ? 'var(--ok-fg)' : p.canEdit ? 'var(--info-fg)' : 'var(--text-secondary)',
              textTransform: 'uppercase',
              whiteSpace: 'nowrap',
            }}
          >
            {workspaceMode === 'field' ? 'Field' : roleLabel}
          </span>
          <NotificationBell hasUser={Boolean(p.hasUser)} />
          <button
            className="btn desktop-only"
            onClick={toggleDark}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
          >
            <Icon name={dark ? 'sun' : 'moon'} />
          </button>
          <button
            ref={menuBtnRef}
            className="btn"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            aria-expanded={drawerOpen}
          >
            <Icon name="menu" />
            <span>Menu</span>
            {(((p.canApprove || p.role === 'manager') && (p.pendingRequestsCount ?? 0) > 0) || (p.isAdmin && (p.pendingUsersCount ?? 0) > 0)) && (
              <span
                style={{
                  background: (p.isAdmin && (p.pendingUsersCount ?? 0) > 0) ? 'var(--status-alert)' : 'var(--status-pending)',
                  color: 'var(--badge-fg)',
                  borderRadius: 999,
                  padding: '1px 6px',
                  fontSize: 10.5,
                  fontWeight: 800,
                  lineHeight: 1.3,
                }}
              >
                {(p.isAdmin && (p.pendingUsersCount ?? 0) > 0 ? (p.pendingUsersCount ?? 0) : 0) + (p.pendingRequestsCount ?? 0)}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Bottom Navigation Bar (Mobile & Tablet <= 1024px) */}
      <nav aria-label="Bottom navigation" className="bottom-nav no-print" data-cols={String(primaryLinks.length)}>
        {primaryLinks.map((l) => {
          const on = isPrimaryNavActive(l, path);
          const showReportsBadge = l.badgeKey === 'pendingReports' && (p.pendingReportsCount ?? 0) > 0;
          return (
            <Link key={l.id} href={l.href} aria-current={on ? 'page' : undefined} style={{ position: 'relative' }}>
              <Icon name={l.icon} />
              <span>{l.label}</span>
              {showReportsBadge && (
                <span
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: '14%',
                    background: 'var(--status-pending)',
                    color: 'var(--badge-fg)',
                    borderRadius: 999,
                    padding: '0 5px',
                    fontSize: 9.5,
                    fontWeight: 800,
                    lineHeight: 1.4,
                  }}
                >
                  {p.pendingReportsCount}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Slide-out Secondary & Admin Actions Drawer */}
      {drawerOpen && (
        <div
          className="drawer-overlay no-print"
          onClick={() => {
            setDrawerOpen(false);
            menuBtnRef.current?.focus();
          }}
        >
          <aside
            className="drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label="App menu"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="drawer-header">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{p.userName || 'BPWI User'}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 3 }}>
                  <span className={`workspace-pill${workspaceMode === 'field' ? ' is-field' : ''}`}>
                    {workspaceLabel}
                  </span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', textTransform: 'uppercase', fontWeight: 700 }}>
                    {roleLabel}
                  </span>
                </div>
              </div>
              <button
                ref={closeBtnRef}
                className="btn"
                onClick={() => {
                  setDrawerOpen(false);
                  menuBtnRef.current?.focus();
                }}
                aria-label="Close menu"
              >
                <Icon name="close" />
              </button>
            </div>

            {drawerSections.map((section) => (
              <div key={section.id} className="drawer-section">
                <div className="drawer-section-label">{section.title}</div>
                <div className="drawer-nav-list">
                  {section.items.map((item) => {
                    const isActive = isDrawerItemActive(item, path, activeTab);
                    return (
                      <Link
                        key={item.id}
                        href={item.href}
                        className="drawer-nav-link"
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => {
                          setDrawerOpen(false);
                          if (item.matchTab) setActiveTab(item.matchTab);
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

            <div className="drawer-section-label" style={{ marginTop: 6 }}>
              Appearance
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              <button className="btn" style={{ justifyContent: 'space-between' }} onClick={toggleDark}>
                <span>Dark Mode</span>
                <b>{dark ? 'ON' : 'OFF'}</b>
              </button>
              <button className="btn" style={{ justifyContent: 'space-between' }} onClick={toggleContrast}>
                <span>High Contrast</span>
                <b>{highContrast ? 'ON' : 'OFF'}</b>
              </button>
              {!isStandalone && (
                <button
                  type="button"
                  className="btn"
                  style={{ justifyContent: 'space-between' }}
                  onClick={() => {
                    setDrawerOpen(false);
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
                className="btn"
                disabled={signingOut}
                style={{ width: '100%', color: 'var(--danger)' }}
                onClick={() => void handleSignOutClick()}
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </aside>
        </div>
      )}

      {editingTitle && (
        <div className="modal-overlay no-print" role="dialog" aria-modal="true" aria-labelledby="brand-dialog-title" onClick={() => !savingTitle && setEditingTitle(false)}>
          <form className="modal-sheet" onClick={(e) => e.stopPropagation()} onSubmit={saveBranding} style={{ maxWidth: 420, display: 'grid', gap: 12 }}>
            <h2 id="brand-dialog-title" style={{ margin: 0, fontSize: 17 }}>
              Edit App Title &amp; Organization
            </h2>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600 }}>
              App Title
              <input className="input" value={appTitle} onChange={(e) => setAppTitle(e.target.value)} required disabled={savingTitle} />
            </label>
            <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600 }}>
              Organization Name
              <input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} required disabled={savingTitle} />
            </label>
            {titleErr && (
              <p role="alert" style={{ margin: 0, fontSize: 12.5, color: 'var(--danger)' }}>
                {titleErr}
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn" onClick={() => setEditingTitle(false)} disabled={savingTitle}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingTitle}>
                {savingTitle ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {signOutConfirmSummary !== null && (
        <div
          className="modal-overlay no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="signout-offline-title"
          onClick={() => !signingOut && setSignOutConfirmSummary(null)}
        >
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420, display: 'grid', gap: 12 }}>
            <h2 id="signout-offline-title" style={{ margin: 0, fontSize: 17 }}>
              Unsaved offline work on this device
            </h2>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              {describeSignOutOfflineWarning(signOutConfirmSummary)}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn"
                disabled={signingOut}
                onClick={() => setSignOutConfirmSummary(null)}
              >
                Stay signed in
              </button>
              <button
                type="button"
                className="btn"
                disabled={signingOut}
                style={{
                  background: 'var(--danger-bg)',
                  color: 'var(--danger-fg)',
                  borderColor: 'var(--danger-border)',
                  fontWeight: 700,
                }}
                onClick={() => void executeSignOut()}
              >
                {signingOut ? 'Signing out…' : 'Discard offline work & Sign out'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
