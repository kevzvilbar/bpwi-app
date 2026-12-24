const CACHE_NAME = 'bpwi-ops-v14';
const PRECACHE = ['/app-icon.svg', '/apple-touch-icon.png', '/app-icon-192.png', '/app-icon-512.png', '/manifest.webmanifest'];
// Strict allow-list: only cache HTML for the data-free /field shell, never /mobile, phone lists, user roles, or admin reports.
const OFFLINE_PAGE_ALLOWLIST = new Set(['/field']);

const OFFLINE_FALLBACK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>BPWI Ops — You are offline</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a}
    main{max-width:360px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;box-shadow:0 1px 3px rgba(15,23,42,.08);text-align:center}
    h1{margin:0 0 8px;font-size:1.25rem;line-height:1.3}
    p{margin:0 0 20px;font-size:.9375rem;line-height:1.5;color:#475569}
    .actions{display:flex;flex-direction:column;gap:10px}
    a,button{display:inline-flex;align-items:center;justify-content:center;height:44px;padding:0 16px;border-radius:10px;font-size:.9375rem;font-weight:600;text-decoration:none;cursor:pointer;border:none}
    .primary{background:#0284c7;color:#fff}
    .secondary{background:#e2e8f0;color:#0f172a}
  </style>
</head>
<body>
  <main>
    <h1>BPWI Ops — You are offline</h1>
    <p>No internet connection detected. Open the offline field logger or try reconnecting.</p>
    <div class="actions">
      <a class="primary" href="/field">Open Field Logger</a>
      <button class="secondary" type="button" onclick="window.location.reload()">Try again</button>
    </div>
  </main>
</body>
</html>`;

function offlineFallbackResponse() {
  return new Response(OFFLINE_FALLBACK_HTML, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

// Bumped on CLEAR_CACHE so a warm-up that is still downloading cannot re-cache a page after sign-out.
let cacheGeneration = 0;

/**
 * Saves the data-free /field app shell and the build assets its HTML references so offline launches work
 * cleanly without caching any server-rendered directory or phone-list pages.
 */
async function warmOfflinePage() {
  const generation = cacheGeneration;
  const res = await fetch('/field', { credentials: 'same-origin', headers: { Accept: 'text/html' } });
  // A redirect means the session is gone (/login); never store that as the field logger.
  if (!res.ok || res.redirected) return;
  const html = await res.clone().text();
  const assets = [...new Set(html.match(/\/_next\/static\/[^"'\\\s)]+\.(?:js|css|woff2)/g) || [])];
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(
    assets.map(async (asset) => {
      if (await cache.match(asset)) return;
      const assetRes = await fetch(asset);
      if (assetRes.ok && generation === cacheGeneration) await cache.put(asset, assetRes);
    }),
  );
  // Stored last: the page is only offered offline once its assets are saved.
  if (generation === cacheGeneration) await cache.put('/field', res);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'CACHE_OFFLINE_PAGE') {
    // Best effort: a failure leaves the previous copy in place and the next page view tries again.
    event.waitUntil(warmOfflinePage().catch(() => {}));
  }
  if (event.data === 'CLEAR_CACHE') {
    cacheGeneration += 1;
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-first for static Next.js build assets and app icons
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/app-icon') ||
    url.pathname.startsWith('/icon-') ||
    url.pathname === '/apple-touch-icon.png'
  ) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Network-only for PWA start_url ('/'): never cache '/' HTML, but serve an offline launch fallback
  if (req.mode === 'navigate' && url.pathname === '/') {
    event.respondWith(
      fetch(req).catch(() =>
        caches
          .match('/field')
          .then((cached) => cached || offlineFallbackResponse()),
      ),
    );
    return;
  }

  // Network-first strictly for allow-listed offline-capable pages; sensitive routes never persist in SW cache
  if (
    OFFLINE_PAGE_ALLOWLIST.has(url.pathname) &&
    (req.mode === 'navigate' || req.headers.get('accept')?.includes('text/html'))
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && !res.redirected) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(req)
            .then((cached) => cached || caches.match('/field'))
            .then((cached) => cached || offlineFallbackResponse()),
        ),
    );
  }
});

// --- Web Push: show alerts while the app is closed (payload built by lib/push/payload.ts) ---
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'BPWI Ops';
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      icon: '/app-icon-192.png',
      badge: '/app-icon-192.png',
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if ('focus' in w && new URL(w.url).origin === self.location.origin) {
          return w.focus().then((c) => ('navigate' in c ? c.navigate(url) : c));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
