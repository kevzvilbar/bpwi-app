/** Reads which roles a SECURITY DEFINER function's body authorizes. Pure, so it can be unit tested. */

const ROLE_EXPR = String.raw`(?:current_role_name\(\)|auth\.role\(\)|\bv_\w*role\b)(?:\s*,\s*''\s*\))?`;
const COMPARISON = new RegExp(
  // The literals are captured in a lookahead so one comparison never swallows the next (`a = 'x' or b = 'y'`).
  String.raw`${ROLE_EXPR}\s*(?:not\s+in|in|=|<>|!=|is\s+distinct\s+from)\s*(?=\(?([^)\n;]*))`,
  'gi',
);
const HELPER_CALL = /(?:public\.)?\b([a-z_][a-z0-9_]*)\s*\(/gi;

/** App roles named in direct role comparisons or called capability helpers, sorted. `service_role` is left out. */
export function rolesChecked(
  source: string,
  helperRoles?: Readonly<Record<string, readonly string[]>>,
): string[] {
  const roles = new Set<string>();
  for (const match of source.matchAll(COMPARISON)) {
    for (const lit of match[1].matchAll(/'([a-z_]+)'/gi)) {
      if (lit[1] !== 'service_role') roles.add(lit[1]);
    }
  }
  if (helperRoles) {
    for (const match of source.matchAll(HELPER_CALL)) {
      const invoked = helperRoles[match[1].toLowerCase()];
      if (invoked) {
        for (const role of invoked) roles.add(role);
      }
    }
  }
  return [...roles].sort();
}

/**
 * Resolves effective role sets for a map of SQL capability helpers (`helperName -> prosrc`),
 * expanding helper-to-helper calls transitively with cycle protection.
 */
export function resolveHelperRoles(
  helperSources: Readonly<Record<string, string>>,
): Record<string, string[]> {
  const normalized: Record<string, string> = {};
  for (const [name, src] of Object.entries(helperSources)) {
    normalized[name.toLowerCase()] = src;
  }

  const cache = new Map<string, string[]>();

  function resolveOne(name: string, stack: Set<string>): string[] {
    const cached = cache.get(name);
    if (cached) return cached;
    if (stack.has(name)) return [];
    const src = normalized[name];
    if (!src) return [];

    stack.add(name);
    const roles = new Set<string>(rolesChecked(src));
    for (const match of src.matchAll(HELPER_CALL)) {
      const callee = match[1].toLowerCase();
      if (callee !== name && callee in normalized) {
        for (const r of resolveOne(callee, stack)) roles.add(r);
      }
    }
    stack.delete(name);

    const out = [...roles].sort();
    cache.set(name, out);
    return out;
  }

  const resolved: Record<string, string[]> = {};
  for (const name of Object.keys(normalized)) {
    resolved[name] = resolveOne(name, new Set());
  }
  return resolved;
}

export const usesCallerIdentity = (source: string): boolean => /auth\.uid\(\)/i.test(source);

export const writesData = (source: string): boolean =>
  /\b(insert\s+into|update\s+\S+\s+set|delete\s+from)\b/i.test(source);
