/**
 * Pure helper that reduces a site's several status counts to ONE headline pill (the worst status) plus
 * plain-text details for everything else, so cards do not show competing pills.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

export interface SiteStatusCounts {
  discrepancy: number;
  out: number;
  low: number;
  overduePm: number;
  openPm: number;
}

export type SiteStatusTone = 'danger' | 'warn' | 'info';

export interface SiteStatusSummary {
  /** The single most severe status, or null when the site has nothing to flag. */
  worst: { label: string; tone: SiteStatusTone } | null;
  /** Remaining statuses in severity order, as plain text for the card's counts line. */
  details: string[];
}

interface Candidate {
  label: string;
  tone: SiteStatusTone;
}

/**
 * Severity order (most severe first): out of stock, discrepancy, PM overdue, low stock, PM open.
 * "PM open" is omitted when PMs are overdue because overdue tasks are already open.
 */
export function summarizeSiteStatus(c: SiteStatusCounts): SiteStatusSummary {
  const ordered: Candidate[] = [];
  if (c.out > 0) ordered.push({ label: `${c.out} out`, tone: 'danger' });
  if (c.discrepancy > 0) ordered.push({ label: `${c.discrepancy} discrepancy`, tone: 'danger' });
  if (c.overduePm > 0) ordered.push({ label: `${c.overduePm} PM overdue`, tone: 'danger' });
  if (c.low > 0) ordered.push({ label: `${c.low} low stock`, tone: 'warn' });
  if (c.openPm > 0 && c.overduePm === 0) ordered.push({ label: `${c.openPm} PM open`, tone: 'info' });

  if (ordered.length === 0) return { worst: null, details: [] };
  const [worst, ...rest] = ordered;
  return { worst, details: rest.map((r) => r.label) };
}
