'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import CommandPalette from '@/components/CommandPalette';
import NotificationBell from '@/components/NotificationBell';
import { clearOfflineQueues, describeSignOutOfflineWarning, getOfflineWorkSummary, type OfflineWorkSummary } from '@/lib/offline-queue';
import { DEFAULT_APP_TITLE, getDocumentTitle, getMobileHeaderLabel, getRoutePageLabel, normalizeAppTitleDisplay } from '@/lib/nav-title';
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
import SignaturePadModal, { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import { FormField, Modal } from '@/components/ui';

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
    case 'sites':
      return (
        <svg {...common}>
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
          <circle cx="12" cy="10" r="3" />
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
    case 'inventory':
      return (
        <svg {...common}>
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      );
    case 'routes':
      return (
        <svg {...common}>
          <circle cx="6" cy="19" r="3" />
          <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
          <circle cx="18" cy="5" r="3" />
        </svg>
      );
    case 'orders':
      return (
        <svg {...common}>
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
          <rect x="8" y="2" width="8" height="4" rx="1" />
          <line x1="8" y1="12" x2="16" y2="12" />
          <line x1="8" y1="16" x2="13" y2="16" />
        </svg>
      );
    case 'handover':
      return (
        <svg {...common}>
          <path d="M17 1l4 4-4 4" />
          <path d="M3 11V9a4 4 0 0 1 4-4h14" />
          <path d="M7 23l-4-4 4-4" />
          <path d="M21 13v2a4 4 0 0 1-4 4H3" />
        </svg>
      );
    case 'kpi':
      return (
        <svg {...common}>
          <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
          <polyline points="17 6 23 6 23 12" />
        </svg>
      );
    case 'plant':
      return (
        <svg {...common}>
          <path d="M2 20V9l6 3V9l6 3V5h3v7l5 2v6z" />
          <line x1="2" y1="20" x2="22" y2="20" />
        </svg>
      );
    case 'water':
      return (
        <svg {...common}>
          <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
        </svg>
      );
    case 'requests':
      return (
        <svg {...common}>
          <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
          <path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
        </svg>
      );
    case 'generate':
      return (
        <svg {...common}>
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      );
    case 'org':
      return (
        <svg {...common}>
          <rect x="9" y="2" width="6" height="5" rx="1" />
          <rect x="2" y="17" width="6" height="5" rx="1" />
          <rect x="16" y="17" width="6" height="5" rx="1" />
          <path d="M12 7v5M5 17v-5h14v5" />
        </svg>
      );
    case 'setup':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    case 'panel-left':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <line x1="9" y1="3" x2="9" y2="21" />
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
  initialSignatureData?: string | null;
  hasUser?: boolean;
}) {
  const path = usePathname();
  const canGenerate = p.canGenerate ?? p.canEdit;
  const canVerifyActivity = p.canVerifyActivity ?? (p.isAdmin || p.role === 'scheduler' || p.role === 'manager');
  const workspaceMode = resolveWorkspaceMode(p.role);
  const roleLabel = p.role === 'manager' ? 'dept head' : p.role;
  const workspaceLabel = workspaceMode === 'field' ? 'Field Workspace' : 'Operations Hub';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [dark, setDark] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [appTitle, setAppTitle] = useState(p.appTitle);
  const [orgName, setOrgName] = useState(p.orgName);
  const displayAppTitle = normalizeAppTitleDisplay(appTitle);
  const routePageLabel = getRoutePageLabel(path, workspaceMode);
  const mobilePageLabel = getMobileHeaderLabel(path, workspaceMode);
  const displayUserName = p.userName || 'BPWI User';
  const userInitials = displayUserName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'BP';
  const [editingTitle, setEditingTitle] = useState(false);
  const [savingTitle, setSavingTitle] = useState(false);
  const [titleErr, setTitleErr] = useState('');
  const [signOutConfirmSummary, setSignOutConfirmSummary] = useState<OfflineWorkSummary | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [isStandalone, setIsStandalone] = useState(true);
  const [mySignature, setMySignature] = useState<string | null>(p.initialSignatureData ?? null);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAppTitle(p.appTitle);
    setOrgName(p.orgName);
  }, [p.appTitle, p.orgName]);

  useEffect(() => {
    setMySignature(p.initialSignatureData ?? null);
  }, [p.initialSignatureData]);

  useEffect(() => {
    const onSigSync = (e: Event) => {
      setMySignature((e as CustomEvent<string | null>).detail ?? null);
    };
    window.addEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigSync);
    return () => window.removeEventListener(USER_SIGNATURE_UPDATED_EVENT, onSigSync);
  }, []);

  useEffect(() => {
    document.title = getDocumentTitle(path, orgName, appTitle, workspaceMode);
  }, [path, appTitle, orgName, workspaceMode]);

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
    setSidebarCollapsed(localStorage.getItem('bpwi-sidebar-collapsed') === '1');
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
    setUserMenuOpen(false);
  }, [path]);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUserMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [userMenuOpen]);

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
    if (!p.hasUser || path.startsWith('/login')) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [p.hasUser, path]);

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

  function toggleSidebarCollapsed() {
    const next = !sidebarCollapsed;
    setSidebarCollapsed(next);
    localStorage.setItem('bpwi-sidebar-collapsed', next ? '1' : '0');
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
    const nextTitle = appTitle.trim() || DEFAULT_APP_TITLE;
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
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intentional full page reload to clear in-memory session & SW caches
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

  const hasPendingMenuAlerts =
    ((p.canApprove || p.role === 'manager') && (p.pendingRequestsCount ?? 0) > 0) ||
    (p.isAdmin && (p.pendingUsersCount ?? 0) > 0);
  const menuAlertTotal =
    (p.isAdmin && (p.pendingUsersCount ?? 0) > 0 ? (p.pendingUsersCount ?? 0) : 0) + (p.pendingRequestsCount ?? 0);

  return (
    <>
      <aside
        className={`app-sidebar no-print${sidebarCollapsed ? ' is-collapsed' : ''}`}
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
          {!sidebarCollapsed && (
            <div className="sidebar-brand-text">
              <div className="topbar-title-row">
                <span className="topbar-title">{displayAppTitle}</span>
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
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                    </svg>
                  </button>
                )}
              </div>
              <div className="topbar-subtitle">{orgName}</div>
            </div>
          )}
        </div>

        <nav aria-label="Main navigation" className="sidebar-nav">
          {drawerSections.map((section) => (
            <div key={section.id} className="sidebar-section">
              {!sidebarCollapsed && <div className="sidebar-section-label">{section.title}</div>}
              <div className="sidebar-nav-list">
                {section.items.map((item) => {
                  const isActive = isDrawerItemActive(item, path, activeTab);
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      className="sidebar-link"
                      aria-current={isActive ? 'page' : undefined}
                      title={sidebarCollapsed ? item.label : undefined}
                      onClick={() => {
                        if (item.matchTab) setActiveTab(item.matchTab);
                      }}
                    >
                      <Icon name={item.icon ?? 'schedule'} />
                      {!sidebarCollapsed && <span className="sidebar-link-label">{item.label}</span>}
                      {(item.badgeCount ?? 0) > 0 && (
                        <span
                          className={`sidebar-badge${item.badgeTone === 'alert' ? ' is-alert' : ''}`}
                          title={`${item.badgeCount} pending`}
                        >
                          {sidebarCollapsed ? item.badgeCount : `${item.badgeCount} pending`}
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
            onClick={toggleDark}
            title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={dark}
            aria-label={sidebarCollapsed ? `Dark mode: ${dark ? 'ON' : 'OFF'}` : undefined}
          >
            <Icon name={dark ? 'sun' : 'moon'} />
            {!sidebarCollapsed && <span>Dark mode: {dark ? 'ON' : 'OFF'}</span>}
          </button>
          {!sidebarCollapsed && (
            <button
              type="button"
              className="btn btn-sm sidebar-footer-btn"
              onClick={toggleContrast}
            >
              <span>High contrast: {highContrast ? 'ON' : 'OFF'}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm sidebar-footer-btn is-signout"
            disabled={signingOut}
            title={sidebarCollapsed ? 'Sign out' : undefined}
            aria-label="Sign out"
            onClick={() => void handleSignOutClick()}
          >
            {!sidebarCollapsed ? (signingOut ? 'Signing out…' : 'Sign out') : '⏻'}
          </button>
        </div>
      </aside>

      <header className="app-topbar no-print">
        <div className="desktop-topbar-left">
          <button
            type="button"
            className="btn btn-sm"
            onClick={toggleSidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name="panel-left" />
          </button>
          <span className="topbar-section-title truncate">{routePageLabel}</span>
        </div>

        <div className="topbar-brand mobile-topbar-brand">
          <Image
            src="/bpwi-logo.svg"
            alt="BP Waterworks, Inc."
            width={32}
            height={24}
            unoptimized
            className="topbar-logo"
          />
          <div className="topbar-brand-text">
            <span className="topbar-title mobile-page-title">{mobilePageLabel}</span>
          </div>
        </div>

        <div className="topbar-actions">
          {p.hasUser && (
            <button
              type="button"
              className="topbar-search-btn"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search sites, operators and actions"
              title="Search sites, operators & actions (Ctrl+K)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <span className="desktop-only">Search</span>
              <span className="desktop-only cmdk-kbd" aria-hidden="true" data-hint="Ctrl K" />
            </button>
          )}
          <NotificationBell hasUser={Boolean(p.hasUser)} />
          <div ref={userMenuRef} className="ui-dropdown desktop-only">
            <button
              type="button"
              className="btn btn-sm topbar-user-menu-btn"
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              aria-label={`${displayUserName} account menu`}
              onClick={() => setUserMenuOpen((prev) => !prev)}
            >
              <span className="topbar-user-avatar" aria-hidden="true" data-initials={userInitials} />
              <span className="topbar-user-menu-name truncate">{displayUserName}</span>
              <span aria-hidden="true" style={{ fontSize: 10, color: 'var(--text-secondary)' }}>▾</span>
            </button>
            {userMenuOpen && (
              <div className="card ui-dropdown-menu align-right topbar-user-menu-panel" role="menu">
                <div className="topbar-user-menu-header">
                  <div className="font-bold text-sm truncate">{displayUserName}</div>
                  <div className="row-wrap" style={{ gap: 6, marginTop: 4 }}>
                    <span
                      className={`topbar-role-pill${
                        workspaceMode === 'field' ? ' is-field' : p.canEdit ? ' is-editor' : ''
                      }`}
                    >
                      {workspaceMode === 'field' ? 'Field' : roleLabel}
                    </span>
                    <span className="text-secondary-xs">{workspaceLabel}</span>
                  </div>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="ui-dropdown-item row-between"
                  onClick={() => {
                    setUserMenuOpen(false);
                    setSignatureModalOpen(true);
                  }}
                >
                  <span>My Signature</span>
                  <span className="text-secondary-xs font-bold">{mySignature ? 'Saved' : 'Not set'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ui-dropdown-item row-between"
                  onClick={toggleDark}
                >
                  <span>Dark mode</span>
                  <span className="text-secondary-xs font-bold">{dark ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ui-dropdown-item row-between"
                  onClick={toggleContrast}
                >
                  <span>High contrast</span>
                  <span className="text-secondary-xs font-bold">{highContrast ? 'ON' : 'OFF'}</span>
                </button>
                {!isStandalone && (
                  <button
                    type="button"
                    role="menuitem"
                    className="ui-dropdown-item"
                    onClick={() => {
                      setUserMenuOpen(false);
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
                  disabled={signingOut}
                  onClick={() => {
                    setUserMenuOpen(false);
                    void handleSignOutClick();
                  }}
                >
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            )}
          </div>
          <button
            ref={menuBtnRef}
            type="button"
            className="mobile-avatar-btn"
            onClick={() => setDrawerOpen(true)}
            aria-label={`${userInitials}, open menu${hasPendingMenuAlerts ? `, ${menuAlertTotal} pending` : ''}`}
            aria-expanded={drawerOpen}
            title={`${displayUserName} — Menu`}
          >
            <span aria-hidden="true" className="mobile-avatar-initials" data-initials={userInitials} />
            {hasPendingMenuAlerts && (
              <span
                className={`mobile-avatar-badge${
                  p.isAdmin && (p.pendingUsersCount ?? 0) > 0 ? ' is-alert' : ''
                }`}
              >
                {menuAlertTotal}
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
            <Link key={l.id} href={l.href} className="bottom-nav-link" aria-current={on ? 'page' : undefined}>
              <Icon name={l.icon} />
              <span>{l.label}</span>
              {showReportsBadge && <span className="bottom-nav-badge">{p.pendingReportsCount}</span>}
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
                <div className="font-bold" style={{ fontSize: 15 }}>{p.userName || 'BPWI User'}</div>
                <div className="row-wrap" style={{ gap: 6, marginTop: 3 }}>
                  <span className={`workspace-pill${workspaceMode === 'field' ? ' is-field' : ''}`}>
                    {workspaceLabel}
                  </span>
                  <span className="text-secondary-xs font-bold" style={{ textTransform: 'uppercase' }}>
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
              Account &amp; Appearance
            </div>
            <div className="stack-sm">
              {p.isAdmin && p.orgId && (
                <button
                  type="button"
                  className="btn row-between"
                  onClick={() => {
                    setDrawerOpen(false);
                    setTitleErr('');
                    setEditingTitle(true);
                  }}
                >
                  <span>Edit App Title &amp; Company</span>
                  <span className="text-secondary-xs font-bold truncate" style={{ maxWidth: 110 }}>
                    {displayAppTitle}
                  </span>
                </button>
              )}
              {p.hasUser && (
                <button
                  type="button"
                  className="btn row-between"
                  onClick={() => {
                    setDrawerOpen(false);
                    setSignatureModalOpen(true);
                  }}
                >
                  <span>My Signature</span>
                  <b>{mySignature ? 'Saved' : 'Set'}</b>
                </button>
              )}
              <button className="btn row-between" onClick={toggleDark}>
                <span>Dark mode</span>
                <b>{dark ? 'ON' : 'OFF'}</b>
              </button>
              <button className="btn row-between" onClick={toggleContrast}>
                <span>High contrast</span>
                <b>{highContrast ? 'ON' : 'OFF'}</b>
              </button>
              {!isStandalone && (
                <button
                  type="button"
                  className="btn row-between"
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
                className="btn w-full"
                disabled={signingOut}
                style={{ color: 'var(--danger)' }}
                onClick={() => void handleSignOutClick()}
              >
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </aside>
        </div>
      )}

      <Modal
        open={editingTitle}
        onClose={() => !savingTitle && setEditingTitle(false)}
        asForm
        onSubmit={saveBranding}
        size="sm"
        busy={savingTitle}
        titleId="brand-dialog-title"
        title="Edit App Title & Organization"
        footer={
          <>
            <button type="button" className="btn" onClick={() => setEditingTitle(false)} disabled={savingTitle}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={savingTitle}>
              {savingTitle ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <FormField label="App Title">
          <input className="input" value={appTitle} onChange={(e) => setAppTitle(e.target.value)} required disabled={savingTitle} />
        </FormField>
        <FormField label="Organization Name">
          <input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} required disabled={savingTitle} />
        </FormField>
        {titleErr && (
          <p role="alert" className="field-error" style={{ margin: 0 }}>
            {titleErr}
          </p>
        )}
      </Modal>

      <Modal
        open={signOutConfirmSummary !== null}
        onClose={() => !signingOut && setSignOutConfirmSummary(null)}
        size="sm"
        busy={signingOut}
        titleId="signout-offline-title"
        title="Unsaved offline work on this device"
        footer={
          <>
            <button type="button" className="btn" disabled={signingOut} onClick={() => setSignOutConfirmSummary(null)}>
              Stay signed in
            </button>
            <button
              type="button"
              className="btn btn-danger-soft"
              disabled={signingOut}
              onClick={() => void executeSignOut()}
            >
              {signingOut ? 'Signing out…' : 'Discard offline work & Sign out'}
            </button>
          </>
        }
      >
        <p className="text-secondary-sm" style={{ margin: 0, lineHeight: 1.45 }}>
          {signOutConfirmSummary !== null ? describeSignOutOfflineWarning(signOutConfirmSummary) : ''}
        </p>
      </Modal>

      {p.hasUser && (
        <CommandPalette
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          role={p.role}
          isAdmin={p.isAdmin}
          canEdit={p.canEdit}
          canApprove={Boolean(p.canApprove)}
          canGenerate={canGenerate}
          canVerifyActivity={canVerifyActivity}
        />
      )}

      {p.hasUser && (
        <SignaturePadModal
          open={signatureModalOpen}
          initialSignature={mySignature}
          saveToProfile
          onClose={() => setSignatureModalOpen(false)}
          onSaved={(nextSig) => setMySignature(nextSig)}
        />
      )}
    </>
  );
}
