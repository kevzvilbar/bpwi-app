'use client';

import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { fmtTimeManila } from '@/lib/date';
import { extractGpsMetadata, formatGpsBadgeLabel } from '@/lib/gps-accuracy';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';
import { ACTIVITY_BY_ID, type DailyActivityRow } from '@/lib/activity-types';
import { formatTelemetryFromRegistry, getSpecialPrintDef, type ActivityPrintMode } from '@/lib/activities/registry';
import { formatTelemetrySummary } from '@/lib/activity-telemetry';
import type { ActivityResolvedReview } from '@/lib/activity-report-parameters';
import { Badge, DropdownMenu } from '@/components/ui';
import { SampleBadge } from '@/components/SampleBadge';
import { canVerifyActivityRow } from '@/lib/sample-logs';

export type PrintPreviewMode = ActivityPrintMode;

function daysUntil(iso: string | null | undefined) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}

export interface ActivityFeedCardProps {
  act: DailyActivityRow;
  area?: { code: string; name: string | null };
  leadName?: string;
  crewNames: string[];
  reviewer?: ActivityResolvedReview | null;
  canVerifyActivity: boolean;
  currentUserId?: string | null;
  canEdit: boolean;
  canDelete: boolean;
  isFlagging: boolean;
  flagReason: string;
  onFlagReasonChange: (reason: string) => void;
  onToggleFlag: () => void;
  onVerify: () => void;
  onConfirmFlag: () => void;
  onTogglePhotoHold?: () => void;
  onPrint: (mode: PrintPreviewMode) => void;
  onEdit: () => void;
  onDelete: () => void;
}

interface ActivityRevisionRow {
  id: string;
  revision_no: number;
  previous_status: string;
  previous_review_note: string | null;
  previous_site_or_well: string | null;
  previous_notes: string | null;
  previous_details: Record<string, unknown>;
  created_at: string;
}

/** Renders a single field activity card with telemetry, GPS badge, photos, and review actions. */
export default function ActivityFeedCard({
  act,
  area,
  leadName,
  crewNames,
  reviewer,
  canVerifyActivity,
  currentUserId,
  canEdit,
  canDelete,
  isFlagging,
  flagReason,
  onFlagReasonChange,
  onToggleFlag,
  onVerify,
  onConfirmFlag,
  onTogglePhotoHold,
  onPrint,
  onEdit,
  onDelete,
}: ActivityFeedCardProps) {
  const [revOpen, setRevOpen] = useState(false);
  const [revLoading, setRevLoading] = useState(false);
  const [revisions, setRevisions] = useState<ActivityRevisionRow[] | null>(null);

  const def = ACTIVITY_BY_ID[act.activity_type];
  const telemetry = formatTelemetrySummary(act);
  const expDays = daysUntil(act.photos_expires_at);
  const statusTone = act.status === 'verified' ? 'ok' : act.status === 'flagged' ? 'danger' : 'info';
  const isResubmitted = act.status === 'submitted' && Boolean(act.review_note);
  const specialPrint = getSpecialPrintDef(act.activity_type);
  const canVerifyThisRow = canVerifyActivityRow(act, canVerifyActivity, currentUserId);

  async function toggleRevisions() {
    if (revOpen) {
      setRevOpen(false);
      return;
    }
    setRevOpen(true);
    if (revisions !== null) return;
    setRevLoading(true);
    try {
      const { data, error } = await supabaseBrowser()
        .from('daily_activity_revisions')
        .select('id, revision_no, previous_status, previous_review_note, previous_site_or_well, previous_notes, previous_details, created_at')
        .eq('activity_id', act.id)
        .order('revision_no', { ascending: false });
      if (!error && Array.isArray(data)) {
        setRevisions(data as unknown as ActivityRevisionRow[]);
      } else {
        setRevisions([]);
      }
    } catch {
      setRevisions([]);
    } finally {
      setRevLoading(false);
    }
  }

  return (
    <div
      className="card card-pad stack-sm"
      style={{ display: 'flex', flexDirection: 'column' }}
    >
      <div className="row-between">
        <span className="badge">
          <span
            aria-hidden="true"
            style={{ width: 6, height: 6, borderRadius: 999, background: def?.color ?? 'var(--primary)', flexShrink: 0 }}
          />
          {def?.label ?? act.activity_type}
        </span>
        <span className="row-wrap" style={{ gap: 5, justifyContent: 'flex-end' }}>
          {act.is_sample && <SampleBadge expiresAt={act.sample_expires_at} />}
          {act.photo_hold && !act.photos_purged_at && (
            <Badge size="sm" tone="warn">
              Evidence hold
            </Badge>
          )}
          {isResubmitted && (
            <Badge size="sm" tone="warn">
              REVISED · NEEDS RE-REVIEW
            </Badge>
          )}
          <Badge size="sm" tone={statusTone}>
            {act.status.charAt(0).toUpperCase() + act.status.slice(1)}
          </Badge>
        </span>
      </div>

      <div className="row-between font-bold" style={{ fontSize: 13.5, alignItems: 'start' }}>
        <span>
          {area ? `${area.code}${area.name ? ` · ${area.name}` : ''}` : 'Unassigned Area'}
          {act.site_or_well ? ` — ${act.site_or_well}` : ''}
        </span>
        <span className="text-secondary-xs" style={{ fontWeight: 500, whiteSpace: 'nowrap' }}>
          {fmtTimeManila(act.completed_at ?? act.created_at)}
        </span>
      </div>

      {act.block_lot && <div className="text-secondary-xs">Location: {act.block_lot}</div>}

      <div className="text-sm">
        Lead: <b>{leadName ?? 'Unspecified'}</b>
        {crewNames.length > 0 && (
          <span className="text-secondary-sm"> · Crew: {crewNames.join(', ')}</span>
        )}
      </div>

      {telemetry.length > 0 && (
        <div
          className="card-pad-xs stack-xs text-xs"
          style={{ borderRadius: 6, background: 'var(--surface-muted)', gap: 2 }}
        >
          {telemetry.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}

      {act.notes && <div className="text-sm">{act.notes}</div>}

      {reviewer && (
        <div
          className="text-xs font-bold row-xs"
          style={{ color: reviewer.action === 'verified' ? 'var(--ok-fg)' : 'var(--danger)' }}
        >
          {reviewer.action === 'verified' ? (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          )}
          <span>
            {reviewer.action === 'verified' ? 'Verified by ' : 'Flagged by '}
            {reviewer.name}
            {reviewer.reviewedAt ? ` · ${fmtTimeManila(reviewer.reviewedAt)}` : ''}
          </span>
        </div>
      )}

      {act.review_note && (
        <div className="alert alert-danger card-pad-xs text-xs">
          <span>
            <b>{isResubmitted ? 'Prior Supervisor Note:' : 'Supervisor Note:'}</b> {act.review_note}
          </span>
        </div>
      )}

      {revOpen && (
        <div
          className="card-pad-xs stack-xs text-xs"
          style={{ borderRadius: 6, background: 'var(--surface-muted)', border: '1px solid var(--border-light)' }}
        >
          <strong>Prior Revision History</strong>
          {revLoading ? (
            <span className="text-secondary-xs">Loading prior revisions…</span>
          ) : !revisions || revisions.length === 0 ? (
            <span className="text-secondary-xs">No prior revision snapshots stored yet.</span>
          ) : (
            revisions.map((rev) => {
              const priorLines = formatTelemetryFromRegistry({
                ...act,
                site_or_well: rev.previous_site_or_well,
                notes: rev.previous_notes,
                details: rev.previous_details ?? {},
              });
              return (
                <div key={rev.id} style={{ paddingTop: 4, borderTop: '1px solid var(--border-light)' }}>
                  <div className="row-between-wrap">
                    <span className="font-bold">
                      Revision #{rev.revision_no} ({rev.previous_status.toUpperCase()})
                    </span>
                    <span className="text-secondary-xs">{fmtTimeManila(rev.created_at)}</span>
                  </div>
                  {rev.previous_site_or_well && <div>Site: {rev.previous_site_or_well}</div>}
                  {priorLines.map((line, idx) => (
                    <div key={idx}>{line}</div>
                  ))}
                  {rev.previous_notes && <div>Notes: {rev.previous_notes}</div>}
                  {rev.previous_review_note && <div>Flag Note: {rev.previous_review_note}</div>}
                </div>
              );
            })
          )}
        </div>
      )}

      {act.gps_lat != null && act.gps_lng != null && (() => {
        const gpsMeta = extractGpsMetadata(act.details);
        const gpsLabel = formatGpsBadgeLabel(act.details);
        const gpsTone =
          gpsMeta.gpsSource === 'map_pin'
            ? 'warn'
            : (gpsMeta.gpsAccuracyM ?? 99) <= 5
              ? 'ok'
              : 'info';
        return (
          <div className="row-wrap text-xs">
            <a
              href={`https://maps.google.com/?q=${act.gps_lat},${act.gps_lng}`}
              target="_blank"
              rel="noreferrer"
              className="font-bold"
              style={{ color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                <circle cx="12" cy="10" r="3" />
              </svg>
              GPS: {act.gps_lat}, {act.gps_lng}
            </a>
            {gpsLabel && <Badge size="sm" tone={gpsTone}>{gpsLabel}</Badge>}
          </div>
        );
      })()}

      {/* Photo thumbnails or purged notice */}
      {act.photos_purged_at ? (
        <div className="text-muted-xs" style={{ fontStyle: 'italic' }}>
          Photos auto-purged after storage retention ({act.photos_purged_at.slice(0, 10)}).
        </div>
      ) : Array.isArray(act.photo_urls) && act.photo_urls.length > 0 ? (
        <div className="stack-xs">
          <div className="row-wrap">
            {act.photo_urls.map((u, idx) => {
              const photoSrc = resolveActivityPhotoUrl(u, act.photo_storage_paths?.[idx]);
              return (
                <a key={idx} href={photoSrc} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private authenticated/signed field evidence photo */}
                  <img
                    src={photoSrc}
                    alt={`Photo ${idx + 1}`}
                    style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--border)' }}
                  />
                </a>
              );
            })}
          </div>
          {act.photo_hold || act.status === 'flagged' ? (
            <span className="text-secondary-xs" style={{ color: 'var(--warn-fg)' }}>
              {act.photo_hold ? 'Protected by supervisor evidence hold (max 365d)' : 'Flagged log exempt from auto-purge (max 365d)'}
            </span>
          ) : (
            expDays !== null && (
              <span
                className="text-secondary-xs"
                style={{ color: expDays <= 5 ? 'var(--warn-fg)' : undefined }}
              >
                {expDays > 0 ? `Storage auto-expires in ${expDays}d` : 'Photo retention expired — ready to purge'}
              </span>
            )
          )}
        </div>
      ) : null}

      {/* Action Bar */}
      <div
        className="row-wrap"
        style={{ gap: 6, marginTop: 'auto', borderTop: '1px solid var(--border-light)', paddingTop: 8 }}
      >
        {canVerifyThisRow && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onVerify}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            Verify
          </button>
        )}
        {canVerifyActivity && !act.is_sample && act.status !== 'flagged' && (
          <button
            type="button"
            className="btn btn-sm btn-danger-soft"
            onClick={onToggleFlag}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            Flag
          </button>
        )}
        {canVerifyActivity && !act.is_sample && !act.photos_purged_at && Array.isArray(act.photo_urls) && act.photo_urls.length > 0 && onTogglePhotoHold && (
          <button type="button" className="btn btn-sm" onClick={onTogglePhotoHold}>
            {act.photo_hold ? 'Release Hold' : 'Hold Photos'}
          </button>
        )}
        {(isResubmitted || act.status === 'flagged') && (
          <button type="button" className="btn btn-sm" onClick={() => void toggleRevisions()}>
            {revOpen ? 'Hide Revisions' : 'Revision History'}
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={() => onPrint('activity')}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="6 9 6 2 18 2 18 9" />
            <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
            <rect x="6" y="14" width="12" height="8" />
          </svg>
          Print Report
        </button>
        {specialPrint && (
          <button
            type="button"
            className="btn btn-sm font-bold"
            onClick={() => onPrint(specialPrint.mode)}
            style={{ color: specialPrint.color }}
          >
            {specialPrint.label}
          </button>
        )}
        {(canEdit || canDelete) && (
          <>
            {canEdit && (
              <button type="button" className="btn btn-sm" onClick={onEdit}>
                Edit
              </button>
            )}
            {canDelete && (
              <div style={{ marginLeft: 'auto' }}>
                <DropdownMenu
                  label="⋯"
                  ariaLabel="More log actions"
                  align="right"
                  items={[{ id: 'delete', label: 'Delete', danger: true, onSelect: onDelete }]}
                />
              </div>
            )}
          </>
        )}
      </div>

      {isFlagging && (
        <div className="row-wrap" style={{ gap: 6, marginTop: 4 }}>
          <input
            className="input flex-1"
            placeholder="Reason for flagging…"
            value={flagReason}
            onChange={(e) => onFlagReasonChange(e.target.value)}
            style={{ fontSize: 12, minWidth: 160 }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onConfirmFlag}
          >
            Confirm
          </button>
        </div>
      )}
    </div>
  );
}
