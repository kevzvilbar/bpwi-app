export function shouldBypassSessionAuth(pathname: string, method: string): boolean {
  const upper = method.toUpperCase();
  // Browser CSP violation reports can arrive from /login or expired sessions without a session cookie.
  if (pathname === '/api/csp-report' && upper === 'POST') return true;
  if (upper !== 'GET' && upper !== 'HEAD') return false;
  // PWA service worker, web manifest, and MapLibre Web Worker must never redirect to /login.
  if (
    pathname === '/sw.js' ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/maplibre-gl-worker.mjs'
  ) {
    return true;
  }
  // Vercel Cron calls GET /api/activities/purge-photos and GET /api/cron/setup-health with a Bearer CRON_SECRET
  // and no session cookie. Both route handlers strictly verify CRON_SECRET via timingSafeEqual and return 401 otherwise.
  return (
    (pathname === '/api/activities/purge-photos' || pathname === '/api/cron/setup-health') &&
    upper === 'GET'
  );
}
