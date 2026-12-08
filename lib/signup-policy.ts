/**
 * Self sign-up policy for the login page.
 *
 * Fail closed: the sign-up form is offered only when `NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP` is explicitly `true`.
 * A missing, empty or misspelled value keeps the deployment invite-only. This only hides the UI; the server-side
 * control is Supabase Authentication -> "Allow new users to sign up" (see README).
 *
 * Callers must pass `process.env.NEXT_PUBLIC_ALLOW_PUBLIC_SIGNUP` literally so Next.js can inline it at build time.
 */
export function isPublicSignupEnabled(raw: string | undefined): boolean {
  return (raw ?? '').trim().toLowerCase() === 'true';
}
