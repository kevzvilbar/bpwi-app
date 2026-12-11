import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { buildCspHeader, generateCspNonce, reportingEndpointsHeader } from '@/lib/csp';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { shouldBypassSessionAuth } from '@/lib/middleware-rules';
import { logError, logWarn } from '@/lib/logger';

let warnedReportOnlyInProd = false;

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const nonce = generateCspNonce();
  const csp = buildCspHeader({
    nonce,
    isDev: process.env.NODE_ENV !== 'production',
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    streetTileUrl: process.env.NEXT_PUBLIC_MAP_STREET_TILE_URL,
    satelliteTileUrl: process.env.NEXT_PUBLIC_MAP_SATELLITE_TILE_URL,
  });
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const isReportOnly = process.env.CSP_REPORT_ONLY === 'true';
  if (isReportOnly && process.env.NODE_ENV === 'production' && !warnedReportOnlyInProd) {
    warnedReportOnlyInProd = true;
    logWarn('csp', 'CSP_REPORT_ONLY=true is active in production; Content-Security-Policy is NOT being enforced.');
  }

  const cspHeaderName = isReportOnly
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy';

  const withCsp = <T extends NextResponse>(response: T): T => {
    response.headers.set(cspHeaderName, csp);
    const reportingEndpoints = reportingEndpointsHeader();
    if (reportingEndpoints) response.headers.set('Reporting-Endpoints', reportingEndpoints);
    return response;
  };
  const nextWithCsp = () => withCsp(NextResponse.next({ request: { headers: requestHeaders } }));

  if (shouldBypassSessionAuth(pathname, req.method)) {
    return nextWithCsp();
  }
  const isLoginRoute = pathname.startsWith('/login');
  const isApiRoute = pathname.startsWith('/api/');
  const { url, key, isConfigured } = getSupabaseEnv();

  if (!isConfigured) {
    if (isApiRoute) {
      return withCsp(
        NextResponse.json(
          { error: 'Supabase environment variables are not configured.' },
          { status: 503 },
        ),
      );
    }
    if (isLoginRoute) {
      return nextWithCsp();
    }
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('error', 'missing_config');
    return withCsp(NextResponse.redirect(loginUrl));
  }

  let res = nextWithCsp();

  try {
    const sb = createServerClient(url, key, {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
          list.forEach(({ name, value }) => req.cookies.set(name, value));
          res = nextWithCsp();
          list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    });

    // Fast, cookie-only session check (getSession() does NOT re-validate the JWT with Supabase). It only gates
    // redirects; every Server Component and API route re-verifies the user with getUser() before touching data,
    // and Row Level Security is the final authority.
    const {
      data: { session },
    } = await sb.auth.getSession();

    if (!session) {
      if (isApiRoute) {
        return withCsp(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
      }
      if (!isLoginRoute) {
        return withCsp(NextResponse.redirect(new URL('/login', req.url)));
      }
      return res;
    }

    if (isLoginRoute) {
      return withCsp(NextResponse.redirect(new URL('/', req.url)));
    }

    return res;
  } catch (err) {
    logError('proxy', 'Proxy auth error', { error: err instanceof Error ? err.message : String(err) });
    if (isApiRoute) {
      return withCsp(NextResponse.json({ error: 'Authentication check failed' }, { status: 500 }));
    }
    if (!isLoginRoute) {
      const loginUrl = new URL('/login', req.url);
      loginUrl.searchParams.set('error', 'auth_error');
      return withCsp(NextResponse.redirect(loginUrl));
    }
    return res;
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
