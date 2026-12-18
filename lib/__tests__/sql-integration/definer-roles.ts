/** Reads which roles a SECURITY DEFINER function's body authorizes. Pure, so it can be unit tested. */

const ROLE_EXPR = String.raw`(?:current_role_name\(\)|auth\.role\(\)|\bv_\w*role\b)(?:\s*,\s*''\s*\))?`;
const COMPARISON = new RegExp(
  // The literals are captured in a lookahead so one comparison never swallows the next (`a = 'x' or b = 'y'`).
  String.raw`${ROLE_EXPR}\s*(?:not\s+in|in|=|<>|!=|is\s+distinct\s+from)\s*(?=\(?([^)\n;]*))`,
  'gi',
);

/** App roles named in role comparisons, sorted. `service_role` is infrastructure, not an app role, so it is left out. */
export function rolesChecked(source: string): string[] {
  const roles = new Set<string>();
  for (const match of source.matchAll(COMPARISON)) {
    for (const lit of match[1].matchAll(/'([a-z_]+)'/gi)) {
      if (lit[1] !== 'service_role') roles.add(lit[1]);
    }
  }
  return [...roles].sort();
}

export const usesCallerIdentity = (source: string): boolean => /auth\.uid\(\)/i.test(source);

export const writesData = (source: string): boolean =>
  /\b(insert\s+into|update\s+\S+\s+set|delete\s+from)\b/i.test(source);
