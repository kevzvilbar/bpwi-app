'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';
import { formatManila } from '@/lib/date';
import type { ChangeRequest, ChangeRequestItem } from '@/lib/profile';
import { approveChangeRequestRpc, rejectChangeRequestRpc } from '@/lib/field-ops-api';

import { describeReviewResult, toggleAllSelection, type ReviewRpcResult } from '@/lib/change-request-conflicts';
import { AlertBanner, Badge, EmptyState, PageHeader, SegmentedTabs, type BadgeTone } from '@/components/ui';
import {
  ChangeRequestOverrideDialog,
  ChangeRequestRejectDialog,
  type OverrideDialog,
  type RejectDialog,
} from '@/components/ChangeRequestDialogs';
import ChangeRequestItems from './ChangeRequestItems';
import { createRequestSnapshots, type RequestDirectory } from './ChangeRequestSnapshots';

type Props = RequestDirectory & {
  requests: ChangeRequest[];
  canApprove: boolean;
  isAdmin?: boolean;
  isManager: boolean;
  currentUserId: string;
  /** True when the page could not load live data to check for conflicts (the server still checks on approval). */
  liveCheckFailed?: boolean;
  /** True when the request list or some items failed to load. Review actions are disabled rather than run against an incomplete list. */
  loadFailed?: boolean;
};

type Tab = 'pending' | 'approved' | 'rejected' | 'all';
type Msg = { type: 'ok' | 'warn' | 'err'; text: string };

const isOpenItem = (i: ChangeRequestItem) => i.status === 'pending' || i.status === 'conflict';
const getOpenItems = (r: ChangeRequest) => (r.items ?? []).filter(isOpenItem);
const hasOpenItems = (r: ChangeRequest) => getOpenItems(r).length > 0;
const isOpenRequest = (r: ChangeRequest) => r.status === 'pending' || (r.status === 'partially_approved' && hasOpenItems(r));
const isClosedApproved = (r: ChangeRequest) => r.status === 'approved' || (r.status === 'partially_approved' && !hasOpenItems(r));

function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'approved':
      return 'ok';
    case 'partially_approved':
      return 'info';
    case 'rejected':
      return 'danger';
    default:
      return 'warn';
  }
}

export default function ChangeRequests(p: Props) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('pending');
  const [selectedItems, setSelectedItems] = useState<Record<string, Set<string>>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<Msg | null>(null);
  const [rejectDialog, setRejectDialog] = useState<RejectDialog | null>(null);
  const [overrideDialog, setOverrideDialog] = useState<OverrideDialog | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [isPending, startTransition] = useTransition();
  const busy = processingId !== null;

  // Results land in a banner at the top of the page, which is off-screen when the approver acted on a card further
  // down. Bring each new message into view, unless a dialog is open (it shows errors itself and covers the page).
  const msgRef = useRef<HTMLDivElement>(null);
  const lastShownMsg = useRef<Msg | null>(null);
  const dialogOpen = rejectDialog !== null || overrideDialog !== null;
  useEffect(() => {
    if (!actionMsg || dialogOpen || lastShownMsg.current === actionMsg) return;
    lastShownMsg.current = actionMsg;
    msgRef.current?.scrollIntoView({ block: 'nearest' });
  }, [actionMsg, dialogOpen]);

  const snapshots = createRequestSnapshots(p);
  const counts = {
    pending: p.requests.filter(isOpenRequest).length,
    approved: p.requests.filter(isClosedApproved).length,
    rejected: p.requests.filter((r) => r.status === 'rejected').length,
    all: p.requests.length,
  };
  const filteredRequests = p.requests.filter((r) =>
    tab === 'pending' ? isOpenRequest(r) : tab === 'approved' ? isClosedApproved(r) : tab === 'rejected' ? r.status === 'rejected' : true,
  );
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: 'pending', label: 'Pending', count: counts.pending },
    { id: 'approved', label: 'Approved & partial', count: counts.approved },
    { id: 'rejected', label: 'Rejected', count: counts.rejected },
    { id: 'all', label: 'All', count: counts.all },
  ];

  function toggleItemSelection(requestId: string, itemId: string) {
    setSelectedItems((prev) => {
      const current = new Set(prev[requestId] ?? []);
      if (current.has(itemId)) current.delete(itemId);
      else current.add(itemId);
      return { ...prev, [requestId]: current };
    });
  }

  function toggleAllItemsForRequest(request: ChangeRequest) {
    const open = getOpenItems(request);
    setSelectedItems((prev) => ({
      ...prev,
      [request.id]: toggleAllSelection(prev[request.id], open.map((i) => i.id)),
    }));
  }

  /**
   * One entry point for every review action. Always sends explicit item ids, so a stale screen can never
   * approve more than what the approver saw: `approveIds` are applied, `rejectIds` are rejected, nothing else moves.
   */
  async function runReview(
    request: ChangeRequest,
    opts: { approveIds?: string[]; rejectIds?: string[]; force?: boolean; note?: string | null },
  ): Promise<boolean> {
    if (busy) return false;
    setProcessingId(request.id);
    setActionMsg(null);
    const approveIds = opts.approveIds ?? [];
    const allowSelfOverride = request.requester_id === p.currentUserId && Boolean(p.isAdmin);
    const note =
      [allowSelfOverride && approveIds.length > 0 ? 'Admin self-override' : null, opts.note?.trim() || null].filter(Boolean).join(' — ') || null;
    let ok = false;

    const { data, error } = await approveChangeRequestRpc<ReviewRpcResult>(supabaseBrowser, {
      requestId: request.id,
      approveIds,
      rejectIds: opts.rejectIds?.length ? opts.rejectIds : null,
      reviewNotes: note,
      forceConflicts: Boolean(opts.force),
      allowSelfOverride,
    });
    setProcessingId(null);

    if (error) {
      setActionMsg({ type: 'err', text: `Review failed: ${error}` });
    } else {
      setActionMsg(describeReviewResult(data));
      setSelectedItems((prev) => ({ ...prev, [request.id]: new Set<string>() }));
      // The note field was saved with this review; clearing it stops the next batch re-appending it to the
      // request's notes. Reject-selected passes its own dialog reason instead, so a typed note is left alone.
      if (opts.note === notes[request.id]) setNotes((prev) => ({ ...prev, [request.id]: '' }));
      ok = true;
      startTransition(() => router.refresh());
    }
    return ok;
  }

  async function handleRejectConfirm() {
    if (!rejectDialog || busy) return;
    const { request, itemIds } = rejectDialog;
    const reason = rejectReason.trim() || 'Rejected by approver';
    let ok = false;

    if (itemIds) {
      ok = await runReview(request, { approveIds: [], rejectIds: itemIds, note: reason });
    } else {
      setProcessingId(request.id);
      setActionMsg(null);
      const { error } = await rejectChangeRequestRpc(supabaseBrowser, request.id, reason);
      setProcessingId(null);
      if (error) {
        setActionMsg({ type: 'err', text: `Rejection failed: ${error}` });
      } else {
        setActionMsg({ type: 'ok', text: 'Remaining items rejected.' });
        ok = true;
        startTransition(() => router.refresh());
      }
    }
    if (ok) {
      setRejectDialog(null);
      setRejectReason('');
    }
  }

  async function handleOverrideConfirm() {
    if (!overrideDialog || busy) return;
    const { request, item } = overrideDialog;
    const ok = await runReview(request, { approveIds: [item.id], force: true, note: notes[request.id] });
    if (ok) setOverrideDialog(null);
  }

  // A failed action leaves its dialog open, and the page banner sits behind the overlay: show the error in the dialog.
  const dialogError =
    actionMsg?.type === 'err' ? <AlertBanner tone="danger">{actionMsg.text}</AlertBanner> : null;

  // Opening a dialog starts clean, so it never shows an error from an earlier action.
  const openRejectDialog = (d: RejectDialog) => {
    setActionMsg(null);
    setRejectDialog(d);
  };
  const openOverrideDialog = (d: OverrideDialog) => {
    setActionMsg(null);
    setOverrideDialog(d);
  };

  return (
    <div className="request-review">
      {/* Header */}
      <PageHeader
        className="mobile-toolbar-compact"
        title="Change Requests & Approvals"
        subtitle="Review, conflict-check, and apply schedule changes proposed by Department Heads outside edit windows."
        actions={
          <button
            type="button"
            className="btn"
            onClick={() => {
              setActionMsg(null);
              startTransition(() => router.refresh());
            }}
            disabled={isPending}
            title="Refresh requests"
          >
            {isPending ? 'Refreshing…' : '↻ Refresh'}
          </button>
        }
      />

      {p.liveCheckFailed && (
        <div className="u-margin-bottom-12px">
          <AlertBanner tone="warn">
            Live conflict check is unavailable right now, so conflicts are not highlighted here. The server still checks every item when you approve.
          </AlertBanner>
        </div>
      )}

      {p.loadFailed && (
        <div className="u-margin-bottom-12px">
          <AlertBanner tone="danger">
            Some change requests or their items could not be loaded, so review actions are turned off to avoid acting on an incomplete list. Use Refresh to try again.
          </AlertBanner>
        </div>
      )}

      {actionMsg && (
        <div ref={msgRef} className="u-margin-bottom-16px">
          <AlertBanner
            tone={actionMsg.type === 'ok' ? 'ok' : actionMsg.type === 'warn' ? 'warn' : 'danger'}
          >
            {actionMsg.text}
          </AlertBanner>
        </div>
      )}

      {/* Tabs */}
      <div className="mobile-scroll-tabs u-margin-bottom-16px">
        <SegmentedTabs
          ariaLabel="Change request status filter"
          value={tab}
          onChange={setTab}
          items={tabs.map((t) => ({ id: t.id, label: `${t.label} (${t.count})` }))}
        />
      </div>

      {/* Requests List */}
      {filteredRequests.length === 0 ? (
        <EmptyState
          minHeight={200}
          title={tab === 'pending' ? 'No pending change requests awaiting approval.' : `No ${tab} change requests found.`}
        />
      ) : (
        <div className="request-list">
          {filteredRequests.map((req) => {
            const items = req.items ?? [];
            const openItems = getOpenItems(req);
            const open = isOpenRequest(req);
            const isSelfRequest = req.requester_id === p.currentUserId;
            const canActOnSelf = !isSelfRequest || Boolean(p.isAdmin);
            const canAct = p.canApprove && open && canActOnSelf && !p.loadFailed;
            const isProcessing = processingId === req.id;
            const selected = selectedItems[req.id] ?? new Set<string>();
            const selectedOpenIds = openItems.filter((i) => selected.has(i.id)).map((i) => i.id);
            const conflictCount = openItems.filter((i) => i.status === 'conflict').length;
            const approvable = openItems.filter((i) => i.status !== 'conflict');
            const approvedN = items.filter((i) => i.status === 'approved').length;
            const rejectedN = items.filter((i) => i.status === 'rejected').length;

            return (
              <div
                key={req.id}
                className="card request-card"
                data-open={open}
              >
                {/* Request Header */}
                <div className="request-header">
                  <div>
                    <div className="request-identity">
                      <span className="request-requester">{req.requester_name || 'Department Head'}</span>
                      <Badge size="sm" tone="neutral">
                        {((req.requester_role === 'manager' ? 'Department Head' : req.requester_role) ?? '').toUpperCase()}
                      </Badge>
                      <Badge size="sm" tone={statusTone(req.status)}>
                        {req.status.replace('_', ' ').toUpperCase()}
                      </Badge>
                    </div>

                    <div className="request-metadata">
                      Submitted {req.submitted_at ? formatManila(req.submitted_at) : formatManila(req.created_at)}
                      {req.reviewed_at && ` · Last reviewed ${formatManila(req.reviewed_at)} by ${req.reviewed_by_name || 'Admin'}`}
                    </div>
                    <div className="request-summary">
                      {items.length} item{items.length === 1 ? '' : 's'}: {approvedN} approved · {rejectedN} rejected · {openItems.length} open
                      {conflictCount > 0 && <strong className="u-color-var-warn-fg"> · {conflictCount} in conflict</strong>}
                    </div>

                    {req.note && (
                      <div className="request-message">
                        &ldquo;{req.note}&rdquo;
                      </div>
                    )}

                    {req.review_notes && (
                      <div className="request-response" data-rejected={req.status === 'rejected'}>
                        <strong>Approver notes:</strong> {req.review_notes}
                      </div>
                    )}
                  </div>

                  {p.canApprove && open && !canActOnSelf && (
                    <span className="request-self-notice">
                      Submitted by you — requires another approver
                    </span>
                  )}

                  {canAct && (
                    <div className="request-actions">
                      {approvable.length > 0 && (
                        <button
                          type="button"
                          className="btn request-approve"
                          onClick={() => runReview(req, { approveIds: approvable.map((i) => i.id), note: notes[req.id] })}
                          disabled={busy}
                          title={isSelfRequest ? 'Explicit admin override to approve your own change request' : conflictCount > 0 ? 'Items in conflict are left open for individual review' : undefined}
                        >
                          {isProcessing ? 'Processing…' : `${isSelfRequest ? 'Admin override: approve' : 'Approve'} ${conflictCount > 0 ? 'non-conflicting' : 'all'} (${approvable.length})`}
                        </button>
                      )}

                      {selectedOpenIds.length > 0 && (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary u-font-weight-700"
                            onClick={() => runReview(req, { approveIds: selectedOpenIds, note: notes[req.id] })}
                            disabled={busy}
                          >
                            Approve selected ({selectedOpenIds.length})
                          </button>
                          <button
                            type="button"
                            className="btn request-reject"
                            onClick={() => openRejectDialog({ request: req, itemIds: selectedOpenIds, count: selectedOpenIds.length })}
                            disabled={busy}
                          >
                            Reject selected ({selectedOpenIds.length})…
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        className="btn request-reject"
                        onClick={() => openRejectDialog({ request: req, itemIds: null, count: openItems.length })}
                        disabled={busy}
                      >
                        {req.status === 'partially_approved' ? 'Reject remaining' : 'Reject all'} ({openItems.length})…
                      </button>
                    </div>
                  )}
                </div>

                {canAct && (
                  <input
                    type="text"
                    className="input request-note"
                    aria-label="Approver note (optional)"
                    placeholder="Note for the requester (optional) — saved with this review"
                    value={notes[req.id] ?? ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                    maxLength={300}
                  />
                )}

                <ChangeRequestItems
                  request={req}
                  items={items}
                  openItems={openItems}
                  selected={selected}
                  selectedOpenIds={selectedOpenIds}
                  canAct={canAct}
                  busy={busy}
                  {...snapshots}
                  isOpenItem={isOpenItem}
                  onToggleAll={() => toggleAllItemsForRequest(req)}
                  onToggleItem={(itemId) => toggleItemSelection(req.id, itemId)}
                  onOpenOverrideDialog={openOverrideDialog}
                />
              </div>
            );
          })}
        </div>
      )}

      {rejectDialog && (
        <ChangeRequestRejectDialog
          rejectDialog={rejectDialog}
          rejectReason={rejectReason}
          busy={busy}
          dialogError={dialogError}
          onChangeReason={setRejectReason}
          onCancel={() => {
            setRejectDialog(null);
            setRejectReason('');
          }}
          onConfirm={handleRejectConfirm}
        />
      )}

      {overrideDialog && (
        <ChangeRequestOverrideDialog
          overrideDialog={overrideDialog}
          busy={busy}
          dialogError={dialogError}
          {...snapshots}
          onCancel={() => setOverrideDialog(null)}
          onConfirm={handleOverrideConfirm}
        />
      )}
    </div>
  );
}
