import { supabaseBrowser } from '@/lib/supabase/client';

export function fetchPaviaShiftHistory() {
  return supabaseBrowser().rpc('pavia_shift_history');
}
