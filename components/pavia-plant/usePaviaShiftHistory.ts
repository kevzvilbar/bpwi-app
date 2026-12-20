'use client';

import { useEffect, useState } from 'react';
import { fetchPaviaShiftHistory } from '@/lib/pavia-shift-history-api';
import type { Database } from '@/lib/supabase/database.types';

export type PaviaShiftHistoryEntry = Database['public']['Functions']['pavia_shift_history']['Returns'][number];

export interface PaviaShiftHistoryState {
  rows: PaviaShiftHistoryEntry[] | null;
  error: string;
  busy: boolean;
  refresh: () => void;
}

/** All-shift "last logged" rows for Pavia Plant (migration 095). Reloads on reconnect, tab focus and offline sync. */
export function usePaviaShiftHistory({ today, revision = 0, enabled = true }: {
  today: string;
  revision?: number;
  enabled?: boolean;
}): PaviaShiftHistoryState {
  const [refreshCount, setRefreshCount] = useState(0);
  const [rows, setRows] = useState<PaviaShiftHistoryEntry[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(enabled);

  useEffect(() => {
    if (!enabled) { setBusy(false); return; }
    let active = true;
    let request = 0;
    async function load() {
      const current = ++request;
      setBusy(true);
      try {
        const result = await fetchPaviaShiftHistory();
        if (!active || current !== request) return;
        if (result.error || !Array.isArray(result.data)) {
          if (['PGRST202', '42883'].includes(result.error?.code ?? '')) {
            setError('Shift history needs database migration 095. Please contact your administrator.');
            return;
          }
          throw new Error('History unavailable');
        }
        setRows(result.data);
        setError('');
      } catch {
        if (active && current === request) setError('Could not refresh shift history. Check your connection and retry.');
      } finally {
        if (active && current === request) setBusy(false);
      }
    }
    const reload = () => { if (!document.hidden) void load(); };
    void load();
    window.addEventListener('online', reload);
    window.addEventListener('bpwi-offline-activity-synced', reload);
    document.addEventListener('visibilitychange', reload);
    return () => {
      active = false;
      window.removeEventListener('online', reload);
      window.removeEventListener('bpwi-offline-activity-synced', reload);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [enabled, today, refreshCount, revision]);

  return { rows, error, busy, refresh: () => setRefreshCount((n) => n + 1) };
}
