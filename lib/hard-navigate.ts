/**
 * Full page navigation (not a client-side route change). Used to refresh auth cookies and RSC state after sign-in,
 * to clear in-memory session and service-worker caches on sign-out, and to start an attachment download from an API route.
 */
export function hardNavigate(url: string): void {
  window.location.href = url;
}
