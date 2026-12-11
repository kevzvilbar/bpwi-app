import { NextResponse } from 'next/server';
import { extractCspReports } from '@/lib/csp-report';
import { logWarn } from '@/lib/logger';

const MAX_REPORT_BYTES = 16 * 1024;
const REPORT_WINDOW_MS = 60_000;
const MAX_REPORTS_PER_IP = 30;
const MAX_TRACKED_IPS = 500;

// Best-effort, per-serverless-instance throttle: buckets reset on cold start and are not shared across instances.
// That is acceptable for this unauthenticated, log-only endpoint (it never writes to the database and every
// report is size-capped); do not reuse this pattern to protect anything that mutates data.
const ipBuckets = new Map<string, { windowStart: number; count: number }>();

function getClientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    const first = fwd.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

function isRateLimited(ip: string, now: number): boolean {
  if (ipBuckets.size >= MAX_TRACKED_IPS && !ipBuckets.has(ip)) {
    for (const [k, entry] of ipBuckets) {
      if (now - entry.windowStart >= REPORT_WINDOW_MS) {
        ipBuckets.delete(k);
      }
    }
    if (ipBuckets.size >= MAX_TRACKED_IPS) {
      const oldestKey = ipBuckets.keys().next().value;
      if (oldestKey !== undefined) ipBuckets.delete(oldestKey);
    }
  }
  const existing = ipBuckets.get(ip);
  if (!existing || now - existing.windowStart >= REPORT_WINDOW_MS) {
    ipBuckets.set(ip, { windowStart: now, count: 1 });
    return false;
  }
  if (existing.count >= MAX_REPORTS_PER_IP) {
    return true;
  }
  existing.count += 1;
  return false;
}

function stripQuery(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.split('?')[0].split('#')[0].slice(0, 300);
}

/**
 * Receives browser CSP violation reports (legacy `report-uri` and Reporting API `report-to` batches), checks origin host + per-IP throttling,
 * and logs sanitized directive diagnostics without query strings or PII.
 */
export async function POST(req: Request) {
  if (isRateLimited(getClientIp(req), Date.now())) {
    return new NextResponse(null, { status: 204 });
  }

  const contentLength = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_REPORT_BYTES) {
    return new NextResponse(null, { status: 413 });
  }

  let rawText = '';
  try {
    rawText = await req.text();
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_REPORT_BYTES) {
    return new NextResponse(null, { status: 413 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  const reports = extractCspReports(parsed);
  if (!reports) {
    return new NextResponse(null, { status: 400 });
  }

  const reqHost = (
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    new URL(req.url).host
  ).toLowerCase();

  for (const report of reports) {
    const docUri = stripQuery(report.documentUri);
    if (docUri) {
      try {
        const docHost = new URL(docUri).host.toLowerCase();
        if (reqHost && docHost !== reqHost) continue;
      } catch {
        continue;
      }
    }

    logWarn('csp-violation', 'Content Security Policy violation reported', {
      documentUri: docUri,
      violatedDirective:
        typeof report.violatedDirective === 'string' ? report.violatedDirective.slice(0, 120) : undefined,
      blockedUri: stripQuery(report.blockedUri),
      disposition: typeof report.disposition === 'string' ? report.disposition.slice(0, 32) : undefined,
    });
  }

  return new NextResponse(null, { status: 204 });
}
