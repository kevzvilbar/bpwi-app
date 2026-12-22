'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { signOut } from '@/lib/browser/session';
import { updateOrganizationBranding } from '@/lib/activity-ops-api';
import { orgBrandingFormSchema, validateWithZod } from '@/lib/form-schemas';
import NotificationBell from '@/components/NotificationBell';
import { clearOfflineQueues, getOfflineWorkSummary, type OfflineWorkSummary } from '@/lib/offline-queue';
import { getDocumentTitle, getMobileHeaderLabel, getRoutePageLabel, normalizeAppTitleDisplay } from '@/lib/nav-title';
import {
  getDrawerSections,
  getPrimaryNavItems,
  isPrimaryNavActive,
  NAV_TAB_SYNC_EVENT,
  resolveWorkspaceMode,
} from '@/lib/navigation';
import NavIcon from '@/components/NavIcon';
import { USER_SIGNATURE_UPDATED_EVENT } from '@/components/SignaturePadModal';
import { NavDesktopSidebar } from '@/components/nav/NavDesktopSidebar';
import { NavMobileDrawer } from '@/components/nav/NavMobileDrawer';
import { NavDialogs } from '@/components/nav/NavDialogs';
import { NavUserMenu } from '@/components/nav/NavUserMenu';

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
  pendingIncidentsCount?: number;
  pendingPaviaRemarksCount?: number;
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
    pendingIncidentsCount: p.pendingIncidentsCount,
    pendingPaviaRemarksCount: p.pendingPaviaRemarksCount,
  });

  async function saveBranding(e: React.FormEvent) {
    e.preventDefault();
    if (!p.orgId) return;
    setTitleErr('');
    const validated = validateWithZod(orgBrandingFormSchema, { appTitle, orgName });
    if (!validated.ok) {
      setTitleErr(validated.error);
      return;
    }
    setSavingTitle(true);
    const { appTitle: nextTitle, orgName: nextOrg } = validated.data;
    const { error } = await updateOrganizationBranding(supabaseBrowser, p.orgId, nextTitle, nextOrg);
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
      await signOut();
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
      <NavDesktopSidebar
        sidebarCollapsed={sidebarCollapsed}
        displayAppTitle={displayAppTitle}
        orgName={orgName}
        orgId={p.orgId}
        isAdmin={p.isAdmin}
        path={path}
        activeTab={activeTab}
        drawerSections={drawerSections}
        dark={dark}
        highContrast={highContrast}
        signingOut={signingOut}
        onEditBranding={() => {
          setTitleErr('');
          setEditingTitle(true);
        }}
        onSelectTab={setActiveTab}
        onToggleDark={toggleDark}
        onToggleContrast={toggleContrast}
        onSignOut={() => void handleSignOutClick()}
      />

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
            <NavIcon name="panel-left" />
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
          <NavUserMenu
            userMenuRef={userMenuRef}
            userMenuOpen={userMenuOpen}
            displayUserName={displayUserName}
            userInitials={userInitials}
            workspaceMode={workspaceMode}
            workspaceLabel={workspaceLabel}
            roleLabel={roleLabel}
            canEdit={p.canEdit}
            mySignature={mySignature}
            dark={dark}
            highContrast={highContrast}
            isStandalone={isStandalone}
            signingOut={signingOut}
            onToggleMenu={() => setUserMenuOpen((prev) => !prev)}
            onCloseMenu={() => setUserMenuOpen(false)}
            onOpenSignature={() => setSignatureModalOpen(true)}
            onToggleDark={toggleDark}
            onToggleContrast={toggleContrast}
            onSignOut={() => void handleSignOutClick()}
          />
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
              <NavIcon name={l.icon} />
              <span>{l.label}</span>
              {showReportsBadge && <span className="bottom-nav-badge">{p.pendingReportsCount}</span>}
            </Link>
          );
        })}
      </nav>

      <NavMobileDrawer
        open={drawerOpen}
        userName={p.userName}
        workspaceMode={workspaceMode}
        workspaceLabel={workspaceLabel}
        roleLabel={roleLabel}
        path={path}
        activeTab={activeTab}
        drawerSections={drawerSections}
        isAdmin={p.isAdmin}
        orgId={p.orgId}
        hasUser={p.hasUser}
        displayAppTitle={displayAppTitle}
        mySignature={mySignature}
        dark={dark}
        highContrast={highContrast}
        isStandalone={isStandalone}
        signingOut={signingOut}
        closeBtnRef={closeBtnRef}
        onClose={() => {
          setDrawerOpen(false);
          menuBtnRef.current?.focus();
        }}
        onSelectTab={setActiveTab}
        onEditBranding={() => {
          setDrawerOpen(false);
          setTitleErr('');
          setEditingTitle(true);
        }}
        onOpenSignature={() => {
          setDrawerOpen(false);
          setSignatureModalOpen(true);
        }}
        onToggleDark={toggleDark}
        onToggleContrast={toggleContrast}
        onSignOut={() => void handleSignOutClick()}
      />

      <NavDialogs
        hasUser={p.hasUser}
        role={p.role}
        isAdmin={p.isAdmin}
        canEdit={p.canEdit}
        canApprove={Boolean(p.canApprove)}
        canGenerate={canGenerate}
        canVerifyActivity={canVerifyActivity}
        editingTitle={editingTitle}
        savingTitle={savingTitle}
        appTitle={appTitle}
        orgName={orgName}
        titleErr={titleErr}
        signOutConfirmSummary={signOutConfirmSummary}
        signingOut={signingOut}
        paletteOpen={paletteOpen}
        signatureModalOpen={signatureModalOpen}
        mySignature={mySignature}
        onChangeAppTitle={setAppTitle}
        onChangeOrgName={setOrgName}
        onCloseEditingTitle={() => setEditingTitle(false)}
        onSaveBranding={(e) => void saveBranding(e)}
        onCloseSignOutConfirm={() => setSignOutConfirmSummary(null)}
        onExecuteSignOut={() => void executeSignOut()}
        onClosePalette={() => setPaletteOpen(false)}
        onCloseSignature={() => setSignatureModalOpen(false)}
        onSavedSignature={setMySignature}
      />
    </>
  );
}
