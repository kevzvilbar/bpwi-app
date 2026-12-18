'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { syncPmTasksFromActivityLogs } from '@/lib/pm-activity-sync-api';
import { shiftIsoDate } from '@/lib/pm-activity-match';

interface Props {
  /** Visible month, `YYYY-MM`. */
  month: string;
  today: string;
  activityTypes: Array<{ code: string; label: string; short_label?: string }>;
}

function monthRange(month: string, today: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  // A log cannot fulfil a PM task in the future.
  // A log from the last day of the previous month can fulfil a PM task on the 1st.
  return { from: shiftIsoDate(`${month}-01`, -1), to: last < today ? last : today };
}

/** Completes planned PM tasks that already have a matching activity log (same day, type and site). */
export default function PmLogSyncButton({ month, today, activityTypes }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function run() {
    const range = monthRange(month, today);
    if (range.to < range.from) {
      setNote('Nothing to sync yet for this month.');
      return;
    }
    setBusy(true);
    setNote(null);
    const res = await syncPmTasksFromActivityLogs(supabaseBrowser, range, activityTypes);
    setBusy(false);
    if (res.firstError && res.completed === 0) {
      setNote(`Could not sync: ${res.firstError}`);
      return;
    }
    setNote(
      res.completed === 0
        ? 'No planned PM tasks have a matching activity log.'
        : `Marked ${res.completed} PM task${res.completed === 1 ? '' : 's'} done from activity logs${res.relinked ? ` (${res.relinked} moved from the wrong day)` : ''}${res.failed ? ` (${res.failed} failed)` : ''}.`,
    );
    if (res.completed > 0) router.refresh();
  }

  return (
    <>
      <button
        className="btn"
        onClick={run}
        disabled={busy}
        title="Mark planned PM tasks done when an activity log already exists for the same day, type and site"
      >
        {busy ? 'Syncing…' : 'Sync from logs'}
      </button>
      {note && (
        <span role="status" className="text-muted-sm">
          {note}
        </span>
      )}
    </>
  );
}
