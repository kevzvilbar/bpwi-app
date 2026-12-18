'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, EmptyState, Modal } from '@/components/ui';
import { supabaseBrowser } from '@/lib/supabase/client';
import { describeOffset, type PmLinkCandidate } from '@/lib/pm-log-candidates';
import { fetchPmLinkCandidates, linkLogToPmTask, type PmManualLinkTask } from '@/lib/pm-manual-link-api';

interface Props {
  task: PmManualLinkTask;
  activityTypes: Array<{ code: string; label: string; short_label?: string }>;
}

/**
 * Manual sync for one PM task: pick the activity log that was the actual work (even when it was logged days
 * early or late) and the PM is marked done on that log's date and credited to its lead and crew.
 */
export default function PmLinkLogButton({ task, activityTypes }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<PmLinkCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setCandidates(null);
    setError(null);
    void fetchPmLinkCandidates(supabaseBrowser, task, activityTypes).then((res) => {
      if (cancelled) return;
      setCandidates(res.candidates);
      setError(res.error);
    });
    return () => {
      cancelled = true;
    };
  }, [open, task, activityTypes]);

  async function link(c: PmLinkCandidate) {
    setBusyId(c.log.id);
    setError(null);
    const res = await linkLogToPmTask(supabaseBrowser, task, c.log);
    setBusyId(null);
    if (!res.ok) {
      setError(res.errorMessage);
      return;
    }
    setOpen(false);
    router.refresh();
  }

  if (task.status !== 'planned') return null;
  return (
    <>
      <button type="button" className="btn btn-xs" onClick={() => setOpen(true)}>
        Link a log
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        titleId={`pm-link-log-${task.id}`}
        title="Link an activity log to this PM"
        subtitle={`${task.title} · scheduled ${task.scheduled_date}${task.locations.length ? ` · ${task.locations.join(', ')}` : ''}`}
        size="md"
      >
        <p className="text-muted-sm">
          Pick the log that was the actual work. The PM is marked done on that log&apos;s date and credited to the
          log&apos;s lead and crew. Same-site logs come first.
        </p>
        {error && <div role="alert" className="badge badge-danger">{error}</div>}
        {candidates === null && !error ? (
          <p role="status">Loading logs…</p>
        ) : candidates && candidates.length === 0 ? (
          <EmptyState
            title="No matching logs"
            description="No sent, unlinked log of this activity type within 3 weeks of the scheduled day. If the work was never logged, mark the PM done with the status menu instead."
          />
        ) : (
          <ul className="pm-link-list">
            {(candidates ?? []).map((c) => (
              <li key={c.log.id} className="pm-link-row row-between-wrap">
                <span>
                  <strong>{c.log.activity_date}</strong> · {c.log.site_or_well || 'No site'}
                  <br />
                  <span className="text-muted-sm">{describeOffset(c.offsetDays)}</span>{' '}
                  {c.siteMatch && <Badge tone="ok" size="sm">Same site</Badge>}{' '}
                  <Badge tone="neutral" size="sm">{c.log.status}</Badge>
                </span>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busyId !== null}
                  onClick={() => void link(c)}
                >
                  {busyId === c.log.id ? 'Linking…' : 'Link & mark done'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
