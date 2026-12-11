import { z } from 'zod';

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

const recordSchema = z.record(z.string(), z.unknown());

const reportingApiEntrySchema = z.object({
  type: z.literal('csp-violation'),
  url: z.unknown().optional(),
  body: recordSchema,
});

function fromLegacy(report: Record<string, unknown>): NormalizedCspReport {
  return {
    documentUri: report['document-uri'],
    violatedDirective: report['violated-directive'],
    blockedUri: report['blocked-uri'],
    disposition: report.disposition,
  };
}

/** Returns normalised reports, or null when the payload is neither a legacy report nor a Reporting API batch. */
export function extractCspReports(parsed: unknown): NormalizedCspReport[] | null {
  if (Array.isArray(parsed)) {
    const out: NormalizedCspReport[] = [];
    for (const item of parsed.slice(0, MAX_REPORTS_PER_REQUEST)) {
      const entry = reportingApiEntrySchema.safeParse(item);
      if (!entry.success) continue;
      const b = entry.data.body;
      out.push({
        documentUri: b.documentURL ?? entry.data.url,
        violatedDirective: b.effectiveDirective ?? b.violatedDirective,
        blockedUri: b.blockedURL,
        disposition: b.disposition,
      });
    }
    return out;
  }

  const obj = recordSchema.safeParse(parsed);
  if (!obj.success) return null;
  const wrapped = recordSchema.safeParse(obj.data['csp-report']);
  return [fromLegacy(wrapped.success ? wrapped.data : obj.data)];
}
