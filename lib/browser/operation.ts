import { supabaseBrowser } from '@/lib/supabase/client';

// Bind only the operation. Resolve the signed-in client when work actually starts,
// including after an account change. Never cache a user's client at module scope.
export function browserOperation<Args extends unknown[], Result>(
  resolve: () => (client: ReturnType<typeof supabaseBrowser>, ...args: Args) => Result,
): (...args: Args) => Result {
  return (...args) => resolve()(supabaseBrowser(), ...args);
}

// Factory-based helpers may validate or short-circuit before opening a client.
export function browserQuery<Args extends unknown[], Result>(
  resolve: () => (getClient: typeof supabaseBrowser, ...args: Args) => Result,
): (...args: Args) => Result {
  return (...args) => resolve()(supabaseBrowser, ...args);
}
