import { supabaseBrowser } from '@/lib/supabase/client';
import { subscribeVisibilityAwareChannel } from '@/lib/supabase/realtime';

export function signOut() {
  return supabaseBrowser().auth.signOut();
}

export function subscribeToChanges(options: Omit<Parameters<typeof subscribeVisibilityAwareChannel>[0], 'sb'>) {
  return subscribeVisibilityAwareChannel({ ...options, sb: supabaseBrowser() });
}
