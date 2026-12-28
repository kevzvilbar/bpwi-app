'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { decideLateLog, pendingLateLogs, type LateLog } from '@/lib/browser/late-logs';

const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** Admin queue for offline logs that synced after the late-entry limit. */
export default function LateLogRequests() {
  const router = useRouter();
  const [rows, setRows] = useState<LateLog[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const res = await pendingLateLogs();
    if (res.error) setError(`Could not load late logs: ${res.error}`);
    else setRows(res.rows);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function decide(id: string, approve: boolean) {
    setBusy(id);
    setError('');
    const failed = await decideLateLog(id, approve);
    setBusy('');
    if (failed) setError(failed);
    else { await load(); router.refresh(); }
  }

  if (!rows.length && !error) return null;
  return <section className="card" aria-label="Late logs waiting for approval">
    <strong>Late logs waiting for approval ({rows.length})</strong>
    {error && <AlertBanner tone="danger">{error}</AlertBanner>}
    {rows.map(({ id, payload }) => <div key={id}>
      <div>
        {text(payload.activity_date)} · {text(payload.activity_type).replaceAll('_', ' ')} · {text(payload.site_or_well) || 'No site'}
        {text(payload.notes) && ` · ${text(payload.notes)}`}
      </div>
      <button type="button" className="btn btn-primary" disabled={busy === id} onClick={() => void decide(id, true)}>Approve</button>{' '}
      <button type="button" className="btn" disabled={busy === id} onClick={() => void decide(id, false)}>Reject</button>
    </div>)}
  </section>;
}
