/** @type {import('next').NextConfig} */
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  // One year, no includeSubDomains/preload: opt in to those deliberately once every subdomain is HTTPS-only.
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
];

const nextConfig = {
  poweredByHeader: false,
  // Type checking runs in `npm run build` via `npm run typecheck`, which raises the V8 stack size.
  // Next's built-in check uses the default stack and overflows ("Maximum call stack size exceeded") on this codebase.
  typescript: { ignoreBuildErrors: true },
  async headers() {
    return [
      {
        source: '/(bpwi-logo\\.png|bpwi-logo\\.svg)',
        headers: [
          ...securityHeaders,
          { key: 'Cache-Control', value: 'public, max-age=604800, immutable' },
        ],
      },
      {
        source: '/(app-icon\\.svg|app-icon-192\\.png|app-icon-512\\.png|apple-touch-icon\\.png|icon-192\\.png|icon-512\\.png)',
        headers: [
          ...securityHeaders,
          { key: 'Cache-Control', value: 'public, max-age=3600, must-revalidate' },
        ],
      },
      {
        source: '/manifest.webmanifest',
        headers: [
          ...securityHeaders,
          { key: 'Cache-Control', value: 'no-cache, must-revalidate' },
        ],
      },
      {
        source: '/maplibre-gl-worker.mjs',
        headers: [
          ...securityHeaders,
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' },
        ],
      },
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
