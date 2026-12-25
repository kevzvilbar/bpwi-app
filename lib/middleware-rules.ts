export function shouldBypassSessionAuth(pathname: string, method: string): boolean {
  const upper = method.toUpperCase();
  // Browser CSP violation reports can arrive from /login or expired sessions without a session cookie.
  if (pathname === '/api/csp-report' && upper === 'POST') return true;
  // Supabase Database Webhook has no session cookie; the route verifies PUSH_WEBHOOK_SECRET itself.
  if (pathname === '/api/push/notify' && upper === 'POST') return true;
  if (upper !== 'GET' && upper !== 'HEAD') return false;
  // PWA service worker, web manifest, and MapLibre Web Worker must never redirect to /login.
  if (
    pathname === '/sw.js' ||
    pathname === '/manifest.webmanifest' ||
    pathname === '/maplibre-gl-worker.mjs'
  ) {
    return true;
  }
  // Vercel Cron calls the paths listed in vercel.json with a Bearer CRON_SECRET and no session cookie.
  // Each of these route handlers verifies CRON_SECRET via timingSafeEqual and returns 401 otherwise.
  return (
    (pathname === '/api/activities/purge-photos' ||
      pathname === '/api/cron/setup-health' ||
      pathname === '/api/cron/accomplishment-reminders' ||
      pathname === '/api/cron/pressure-missing') &&
    upper === 'GET'
  );
}
