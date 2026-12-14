'use client';

import { useEffect, useState } from 'react';
import type { JobOrderRow } from '@/lib/activity-types';
import { updateJobOrderStatusRow } from '@/lib/field-ops-api';
import { buildReopenJobOrderPatch } from '@/lib/job-order-reopen';
import { supabaseBrowser } from '@/lib/supabase/client';
import { AlertBanner, FormField, Modal } from '@/components/ui';

interface ReopenJobOrderModalProps {
  jobOrder: JobOrderRow | null;
  attemptCount: number;
  reopenedByName?: string | null;
  onClose: () => void;
  onReopened: (jo: JobOrderRow) => void;
  onError?: (msg: string) => void;
}

export default function ReopenJobOrderModal({
  jobOrder,
  attemptCount,
  reopenedByName,
  onClose,
  onReopened,
  onError,
}: ReopenJobOrderModalProps) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const joId = jobOrder?.id ?? null;
  useEffect(() => {
    setReason('');
    setErrMsg(null);
  }, [joId]);

  if (!jobOrder) return null;

  const nextLabel = attemptCount > 0 ? 'In Progress' : 'Pending';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!jobOrder) return;
    setSaving(true);
    setErrMsg(null);
    const patch = buildReopenJobOrderPatch(jobOrder, {
      reason,
      attemptCount,
      reopenedByName,
    });
    const { data: updated, error } = await updateJobOrderStatusRow(supabaseBrowser, jobOrder.id, patch);
    setSaving(false);
    if (error || !updated) {
      const msg = error ?? 'Failed to reopen job order.';
      setErrMsg(msg);
      onError?.(`Reopen JO error: ${msg}`);
      return;
    }
    onReopened(updated);
    onClose();
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Reopen Job Order"
      titleId="reopen-jo-modal-title"
      subtitle={`${jobOrder.jo_number} · ${jobOrder.title}`}
      asForm
      busy={saving}
      onSubmit={handleSubmit}
      footer={
        <div className="row-end w-full u-gap-6px">
          <button type="button" className="btn btn-sm" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
            {saving ? 'Reopening…' : `Reopen as ${nextLabel}`}
          </button>
        </div>
      }
    >
      <div className="stack-sm">
        {errMsg && <AlertBanner tone="danger">{errMsg}</AlertBanner>}
        <p className="text-secondary-xs">
          Moves this job order back to <b>{nextLabel}</b> and clears its completion timestamp and verifier stamp so the crew can log remaining work.
        </p>
        <FormField label="Reason for reopening (optional)">
          <textarea
            id="reopen-jo-reason"
            className="input"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Closed prematurely — dosing pump still clogged"
          />
        </FormField>
      </div>
    </Modal>
  );
}
