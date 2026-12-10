/**
 * Pure pagination and PostgREST site-filter helpers for multi-page Supabase queries.
 *
 * Uses zero `@/` or Next.js imports so Node's native test runner executes it directly.
 */

export const DEFAULT_QUERY_PAGE_SIZE = 1000;
export const DEFAULT_MAX_QUERY_PAGES = 50;

export interface PaginatedPageResult<T> {
  data: T[] | null;
  error: { message: string; code?: string } | null;
}

export interface FetchAllPagesResult<T> {
  data: T[];
  error: { message: string; code?: string } | null;
  pagesFetched: number;
  truncated: boolean;
}

/**
 * Fetches every page of a deterministically ordered Supabase query using `.range(from, to)`
 * until a partial page is returned or `maxPages` is reached.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<PaginatedPageResult<T>>,
  opts?: { pageSize?: number; maxPages?: number },
): Promise<FetchAllPagesResult<T>> {
  const pageSize = Math.max(1, opts?.pageSize ?? DEFAULT_QUERY_PAGE_SIZE);
  const maxPages = Math.max(1, opts?.maxPages ?? DEFAULT_MAX_QUERY_PAGES);
  const out: T[] = [];
  let pagesFetched = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await fetchPage(from, to);
    pagesFetched += 1;
    if (error) {
      return { data: out, error, pagesFetched, truncated: false };
    }
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) {
      return { data: out, error: null, pagesFetched, truncated: false };
    }
  }

  return { data: out, error: null, pagesFetched, truncated: true };
}

/**
 * Builds a PostgREST `ilike` pattern for a site name that tolerates internal whitespace
 * differences (matching `normalizeLocationKey` / `matchesSiteName` semantics) while escaping
 * SQL LIKE wildcards (`%`, `_`, `\`).
 */
export function buildSiteNameIlikePattern(siteName: string): string {
  const trimmed = siteName.trim();
  if (!trimmed) return '';
  const escaped = trimmed.replace(/[\\%_]/g, '\\$&');
  return escaped.replace(/\s+/g, '%');
}

function quotePostgrestValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Builds a PostgREST `.or(...)` filter string matching any of `siteNames` (case- and
 * whitespace-insensitively on `site_or_well`) or any of `areaIds` (on `area_code_id`).
 * Returns `null` when both inputs are empty.
 */
export function buildSiteActivityOrFilter(
  siteNames: readonly string[],
  areaIds: readonly string[] = [],
): string | null {
  const clauses: string[] = [];
  const seenPatterns = new Set<string>();

  for (const raw of siteNames) {
    const pattern = buildSiteNameIlikePattern(raw);
    if (!pattern) continue;
    const key = pattern.toLowerCase();
    if (seenPatterns.has(key)) continue;
    seenPatterns.add(key);
    clauses.push(`site_or_well.ilike.${quotePostgrestValue(pattern)}`);
  }

  const cleanAreaIds = Array.from(
    new Set(areaIds.map((id) => id.trim()).filter((id) => /^[0-9a-f-]{36}$/i.test(id))),
  );
  if (cleanAreaIds.length > 0) {
    clauses.push(`area_code_id.in.(${cleanAreaIds.join(',')})`);
  }

  return clauses.length > 0 ? clauses.join(',') : null;
}

/**
 * Checks whether an activity row belongs to a non-supervisor user (matching `buildOwnActivityOrFilter`).
 */
export function isOwnActivityRow(
  row: {
    logged_by?: string | null;
    lead_operator_id?: string | null;
    crew_operator_ids?: readonly string[] | null;
  },
  userId: string | null | undefined,
  operatorId: string | null | undefined,
): boolean {
  if (userId && row.logged_by === userId) return true;
  if (operatorId) {
    if (row.lead_operator_id === operatorId) return true;
    if (Array.isArray(row.crew_operator_ids) && row.crew_operator_ids.includes(operatorId)) return true;
  }
  return false;
}
