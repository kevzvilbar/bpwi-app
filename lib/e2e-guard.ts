/**
 * Safety guard for the authenticated E2E workflows that create and delete real rows.
 *
 * Mutation tests only run when the app under test is pointed at the Supabase project the operator
 * explicitly declared as staging. This makes it impossible to run them against production by merely
 * copying a production `.env.local` and setting `E2E_ALLOW_MUTATIONS=true`.
 *
 * Uses zero `@/` imports so Node's native test runner executes it directly.
 */

export interface MutationGuard {
  allowed: boolean;
  /** Human-readable reason shown in the Playwright skip message when `allowed` is false. */
  reason: string;
}

export function resolveMutationGuard(env: Record<string, string | undefined>): MutationGuard {
  if (env.E2E_ALLOW_MUTATIONS?.trim() !== 'true') {
    return { allowed: false, reason: 'E2E_ALLOW_MUTATIONS is not "true"' };
  }
  const ref = env.E2E_STAGING_PROJECT_REF?.trim().toLowerCase();
  if (!ref) {
    return {
      allowed: false,
      reason: 'E2E_STAGING_PROJECT_REF is not set (declare the staging Supabase project ref to allow mutations)',
    };
  }
  const rawUrl = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!rawUrl) {
    return { allowed: false, reason: 'NEXT_PUBLIC_SUPABASE_URL is not set, so the target project cannot be verified' };
  }
  let host: string;
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return { allowed: false, reason: 'NEXT_PUBLIC_SUPABASE_URL is not a valid URL' };
  }
  // Exact host (local stack, e.g. 127.0.0.1) or the project-ref label of <ref>.supabase.co.
  if (host === ref || host === `${ref}.supabase.co`) {
    return { allowed: true, reason: '' };
  }
  return {
    allowed: false,
    reason: `NEXT_PUBLIC_SUPABASE_URL host does not match E2E_STAGING_PROJECT_REF (${ref}); refusing to mutate a non-staging project`,
  };
}
