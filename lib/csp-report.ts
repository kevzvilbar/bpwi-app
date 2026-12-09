/**
 * Normalises CSP violation reports from both delivery mechanisms into one shape:
 *  - legacy `report-uri`: `{ "csp-report": { "document-uri", "violated-directive", "blocked-uri", "disposition" } }`
 *    (content type `application/csp-report`), or the same keys unwrapped;
 *  - Reporting API `report-to`: `[ { "type": "csp-violation", "url", "body": { "documentURL",
 *    "effectiveDirective", "blockedURL", "disposition" } } ]` (content type `application/reports+json`).
 * Only fields the handler logs are returned; non-CSP report types (deprecation, intervention, ...) are ignored.
 */
export interface NormalizedCspReport {
  documentUri?: unknown;
  violatedDirective?: unknown;
  blockedUri?: unknown;
  disposition?: unknown;
}

const MAX_REPORTS_PER_REQUEST = 10;

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function fromLegacy(report: Record<string, unknown>): NormalizedCspReport {
  return {
    documentUri: report['document-uri'],
    violatedDirective: report['violated-directive'],
    blockedUri: report['blocked-uri'],
    disposition: report.disposition,
  };
}

function fromReportingApi(entry: Record<string, unknown>): NormalizedCspReport | null {
  if (entry.type !== 'csp-violation' || !isRecord(entry.body)) return null;
  const b = entry.body;
  return {
    documentUri: b.documentURL ?? entry.url,
    violatedDirective: b.effectiveDirective ?? b.violatedDirective,
    blockedUri: b.blockedURL,
    disposition: b.disposition,
  };
}

/** Returns normalised reports, or null when the payload is neither a legacy report nor a Reporting API batch. */
export function extractCspReports(parsed: unknown): NormalizedCspReport[] | null {
  if (Array.isArray(parsed)) {
    return parsed
      .slice(0, MAX_REPORTS_PER_REQUEST)
      .filter(isRecord)
      .map(fromReportingApi)
      .filter((r): r is NormalizedCspReport => r !== null);
  }
  if (!isRecord(parsed)) return null;
  const wrapped = parsed['csp-report'];
  return [fromLegacy(isRecord(wrapped) ? wrapped : parsed)];
}
