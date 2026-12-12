import type { Viewport } from 'next';
import { headers } from 'next/headers';
import localFont from 'next/font/local';
import './globals.css';
import Nav from '@/components/Nav';
import PwaRegister from '@/components/PwaRegister';
import PwaInstallPrompt from '@/components/PwaInstallPrompt';
import DialogA11y from '@/components/DialogA11y';
import PendingApproval from '@/components/PendingApproval';
import EditAccessBanner from '@/components/EditAccessBanner';
import OfflineSyncBanner from '@/components/OfflineSyncBanner';
import { getProfile, type EditGrant } from '@/lib/profile';
import { getSupabaseEnv } from '@/lib/supabase/env';

export const metadata = {
  title: 'BP Waterworks · Plant Operations Schedule',
  description: 'Plant operations roster and schedule monitoring for BP Waterworks, Inc.',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default' as const,
    title: 'BPWI Ops',
  },
  icons: {
    icon: [
      { url: '/app-icon.svg', type: 'image/svg+xml' },
      { url: '/app-icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
};

// Self-hosted variable fonts (Latin subset) from the @fontsource-variable packages, so builds and CI never depend on
// fonts.googleapis.com and the PWA's offline shell can cache the same-origin woff2 files.
const plusJakartaSans = localFont({
  src: '../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2',
  weight: '200 800',
  variable: '--font-sans',
  display: 'swap',
});

const outfit = localFont({
  src: '../node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-display',
  display: 'swap',
});

const jetbrainsMono = localFont({
  src: '../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
  weight: '100 800',
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#eff3f8' },
    { media: '(prefers-color-scheme: dark)', color: '#060a13' },
  ],
};

const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var t=localStorage.getItem('bpwi-theme');var d=t?t==='dark':(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);var hc=localStorage.getItem('bpwi-hc')==='1';document.documentElement.dataset.theme=d?'dark':'light';document.documentElement.dataset.contrast=hc?'high':'normal';}catch(e){}})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let profile = {
    hasUser: false,
    userId: '',
    userEmail: '',
    isActive: true,
    pendingUsersCount: 0,
    pendingRequestsCount: 0,
    pendingReportsCount: 0,
    pendingIncidentsCount: 0,
    pendingPaviaRemarksCount: 0,
    role: 'viewer',
    name: '',
    orgId: '',
    orgName: 'BP Waterworks, Inc.',
    appTitle: 'Plant Operations',
    signatureData: null as string | null,
    canEdit: false,
    canGenerate: false,
    canApprove: false,
    isAdmin: false,
    isManager: false,
    canVerifyActivity: false,
    editGrant: null as EditGrant | null,
    nextGrant: null as EditGrant | null,
  };
  if (getSupabaseEnv().isConfigured) {
    try {
      const p = await getProfile();
      profile = {
        hasUser: Boolean(p.user),
        userId: p.user?.id ?? '',
        userEmail: p.user?.email ?? '',
        isActive: p.isActive,
        pendingUsersCount: p.pendingUsersCount,
        pendingRequestsCount: p.pendingRequestsCount,
        pendingReportsCount: p.pendingReportsCount,
        pendingIncidentsCount: p.pendingIncidentsCount,
        pendingPaviaRemarksCount: p.pendingPaviaRemarksCount,
        role: p.role,
        name: p.name,
        orgId: p.orgId,
        orgName: p.orgName,
        appTitle: p.appTitle,
        signatureData: p.signatureData,
        canEdit: p.canEdit,
        canGenerate: p.canGenerate,
        canApprove: p.canApprove,
        isAdmin: p.isAdmin,
        isManager: p.isManager,
        canVerifyActivity: p.canVerifyActivity,
        editGrant: p.editGrant,
        nextGrant: p.nextGrant,
      };
    } catch {
      /* static prerender or unauthenticated */
    }
  }
  const pendingApproval = profile.hasUser && !profile.isActive;
  let nonce: string | undefined;
  try {
    nonce = (await headers()).get('x-nonce') ?? undefined;
  } catch {
    /* static prerender without request headers */
  }
  return (
    <html lang="en" className={`${plusJakartaSans.variable} ${outfit.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body>
        <a className="skip-link" href="#main-content">Skip to content</a>
        <PwaRegister />
        <PwaInstallPrompt />
        <DialogA11y />
        {!pendingApproval && (
          <Nav
            role={profile.role}
            userId={profile.userId}
            userName={profile.name}
            orgId={profile.orgId}
            orgName={profile.orgName}
            appTitle={profile.appTitle}
            canEdit={profile.canEdit}
            canGenerate={profile.canGenerate}
            canApprove={profile.canApprove}
            canVerifyActivity={profile.canVerifyActivity}
            isAdmin={profile.isAdmin}
            pendingUsersCount={profile.pendingUsersCount}
            pendingRequestsCount={profile.pendingRequestsCount}
            pendingReportsCount={profile.pendingReportsCount}
            pendingIncidentsCount={profile.pendingIncidentsCount}
            pendingPaviaRemarksCount={profile.pendingPaviaRemarksCount}
            initialSignatureData={profile.signatureData}
            hasUser={profile.hasUser}
          />
        )}
        {profile.hasUser && !pendingApproval && <OfflineSyncBanner userId={profile.userId} />}
        {profile.isManager && !pendingApproval && <EditAccessBanner active={profile.editGrant} next={profile.nextGrant} userId={profile.userId} />}
        <main id="main-content" tabIndex={-1} className="app-main">
          <PendingApproval pending={pendingApproval} userId={profile.userId} userName={profile.name} userEmail={profile.userEmail}>
            {children}
          </PendingApproval>
        </main>
      </body>
    </html>
  );
}
