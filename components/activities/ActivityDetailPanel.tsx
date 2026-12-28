'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchActivityRevisions } from '@/lib/browser/activity-ops-api';
import { type ActivityRevisionRow } from '@/lib/activity-ops-api';
import { fmtTimeManila, formatShortDayDate } from '@/lib/date';
import { siteHref, siteTabHref } from '@/lib/site-detail';
import { resolvePumpVfdConfig } from '@/lib/pump-vfd';
import { extractGpsMetadata, formatGpsBadgeLabel } from '@/lib/gps-accuracy';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';
import { isValidCoordinate } from '@/lib/route-footprints';
import { ACTIVITY_BY_ID, type DailyActivityRow, type JobOrderRow } from '@/lib/activity-types';
import { formatTelemetryFromRegistry, getSpecialPrintDef, type ActivityPrintMode } from '@/lib/activities/registry';
import { formatTelemetrySummary } from '@/lib/activity-telemetry';
import type { ActivityResolvedReview } from '@/lib/activity-report-parameters';
import { Badge, DropdownMenu, type DropdownMenuItem } from '@/components/ui';
import { SampleBadge } from '@/components/SampleBadge';
import { canVerifyActivityRow } from '@/lib/sample-logs';
import MiniLocationMap from '@/components/MiniLocationMap';
import TimeCorrection, { TimeCorrectionEntry } from './TimeCorrection';
import { isLoggedLate } from '@/lib/late-entry';
import DetailFlagBox from './DetailFlagBox';
import DetailFollowUpSection from './DetailFollowUpSection';
import { RawImage } from '@/components/ui/RawImage';

export interface ActivityDetailPanelProps {
  act: DailyActivityRow;
  area?: { code: string; name: string | null };
  leadName?: string;
  crewNames: string[];
  reviewer?: ActivityResolvedReview | null;
  isFlagging: boolean;
  flagReason: string;
  onFlagReasonChange: (reason: string) => void;
  onConfirmFlag: () => void;
  onConfirmFlagAndFollowUp?: () => void;
  onCancelFlag: () => void;
  followUps?: JobOrderRow[];
  opBy?: Map<string, { full_name: string }>;
  attemptsByJoId?: Map<string, DailyActivityRow[]>;
  canLogActivity?: boolean; canManageFollowUp?: boolean;
  isAdmin?: boolean; onTimeCorrected?: (date: string) => void;
  onFulfillJobOrder?: (jo: JobOrderRow) => void;
  onEditFollowUp?: (jo: JobOrderRow) => void; onCancelFollowUp?: (jo: JobOrderRow) => Promise<void> | void; onReopenFollowUp?: (jo: JobOrderRow) => void; onVerifyFollowUp?: (jo: JobOrderRow) => Promise<void> | void; onReturnFollowUp?: (jo: JobOrderRow) => Promise<void> | void;
}

export interface ActivityDetailFooterProps {
  act: DailyActivityRow;
  canVerifyActivity: boolean;
  currentUserId?: string | null;
  isAdmin?: boolean; currentOperatorId?: string | null;
  canEdit: boolean;
  canDelete: boolean;
  isFlagging: boolean;
  onVerify: () => void;
  onToggleFlag: () => void;
  onTogglePhotoHold?: () => void;
  onPrint: (mode: ActivityPrintMode) => void;
  onEdit: () => void;
  onDelete: () => void;
  canCreateFollowUp?: boolean;
  onCreateFollowUp?: () => void;
}

function daysUntil(iso: string | null | undefined) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}

/** Structured record view rendered inside the Operations Monitor activity SlideOver. */
export function ActivityDetailPanel({
  act,
  area,
  leadName,
  crewNames,
  reviewer,
  isFlagging,
  flagReason,
  onFlagReasonChange,
  onConfirmFlag,
  onConfirmFlagAndFollowUp,
  onCancelFlag,
  followUps, opBy, attemptsByJoId, canLogActivity, canManageFollowUp,
  onFulfillJobOrder, onEditFollowUp, onCancelFollowUp, onReopenFollowUp, onVerifyFollowUp, onReturnFollowUp,
  isAdmin, onTimeCorrected }: ActivityDetailPanelProps) {
  const [revResult, setRevResult] = useState<{ actId: string; rows: ActivityRevisionRow[] } | null>(null);
  const def = ACTIVITY_BY_ID[act.activity_type];
  const telemetry = formatTelemetrySummary(act);
  const expDays = daysUntil(act.photos_expires_at);
  const statusTone = act.status === 'verified' ? 'ok' : act.status === 'flagged' ? 'danger' : 'info';
  const isResubmitted = act.status === 'submitted' && Boolean(act.review_note);
  const shouldLoadRevisions = isResubmitted || act.status === 'flagged' || Boolean(act.review_note) || (act.revision_count ?? 0) > 0;

  useEffect(() => {
    if (!isFlagging) return;
    const el = document.getElementById(`flag-reason-${act.id}`) as HTMLInputElement | null;
    if (!el) return;
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    el.focus();
  }, [isFlagging, act.id]);

  useEffect(() => {
    if (!shouldLoadRevisions) return;
    let active = true;
    const load = async () => {
      const rows = await fetchActivityRevisions(act.id);
      if (!active) return;
      setRevResult({ actId: act.id, rows });
    };
    void load();
    return () => {
      active = false;
    };
  }, [act.id, act.revision_count, shouldLoadRevisions]);

  const revisions = revResult?.actId === act.id ? revResult.rows : null;
  const revLoading = shouldLoadRevisions && revisions === null;
  const hasGps = isValidCoordinate(act.gps_lat, act.gps_lng);

  return (
    <div className="stack-md">
      {/* Status & Context Badges */}
      <div className="row-between-wrap u-gap-6px">
        <span className="badge">
          <span
            aria-hidden="true"
            style={{ width: 7, height: 7, borderRadius: 999, background: def?.color ?? 'var(--primary)', flexShrink: 0 }}
          />
          {def?.label ?? act.activity_type}
        </span>
        <div className="row-wrap u-gap-6px">
          {act.is_sample && <SampleBadge expiresAt={act.sample_expires_at} />}
          {act.photo_hold && !act.photos_purged_at && (
            <Badge size="sm" tone="warn">Evidence hold</Badge>
          )}
          {isResubmitted && (
            <Badge size="sm" tone="warn">Revised · Needs Re-Review</Badge>
          )}
          <Badge size="sm" tone={statusTone}>
            {act.status.charAt(0).toUpperCase() + act.status.slice(1)}
          </Badge>
        </div>
      </div>

      {/* Metadata Record Grid */}
      <div className="detail-meta-grid">
        <div className="detail-meta-item">
          <span className="detail-meta-label">Site / Well</span>
          <span className="detail-meta-value">
            {act.site_or_well ? (
              <>
                <Link href={siteHref(act.site_or_well)} className="x-e07f8c">
                  {act.site_or_well}
                </Link>
                {act.activity_type === 'pump_monitoring' && resolvePumpVfdConfig(act.site_or_well).fields.length > 0 && (
                  <>
                    {' · '}
                    <Link href={siteTabHref(act.site_or_well, 'pump-frequency')} className="text-secondary-xs">
                      Pump frequency history
                    </Link>
                  </>
                )}
              </>
            ) : (
              area?.name || area?.code || 'Unassigned'
            )}
          </span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">Station / Area</span>
          <span className="detail-meta-value">
            {area ? `${area.code}${area.name ? ` · ${area.name}` : ''}` : 'Unassigned'}
          </span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">Lead Operator</span>
          <span className="detail-meta-value">{leadName ?? 'Unspecified'}</span>
        </div>
        <div className="detail-meta-item">
          <span className="detail-meta-label">{act.activity_type === 'facility_outage' ? (act.details?.outageEvent === 'restoration' ? 'Restoration time' : 'Shutdown time') : 'Logged At'}</span>
          <span className="detail-meta-value tabular-nums">
            {formatShortDayDate(act.activity_date)} · {fmtTimeManila(act.completed_at ?? act.created_at)}
          </span>
          {isLoggedLate(act) && <Badge size="sm" tone="warn">Logged late</Badge>}
        </div>
        {crewNames.length > 0 && (
          <div className="detail-meta-item u-grid-column-1-1">
            <span className="detail-meta-label">Crew Tagged</span>
            <span className="detail-meta-value">{crewNames.join(', ')}</span>
          </div>
        )}
        {act.block_lot && (
          <div className="detail-meta-item u-grid-column-1-1">
            <span className="detail-meta-label">Block / Lot / Reference</span>
            <span className="detail-meta-value">{act.block_lot}</span>
          </div>
        )}
      </div>

      {isAdmin && <TimeCorrection key={act.id} act={act} onCorrected={onTimeCorrected} />}
      {/* Field Telemetry & Observations */}
      {(telemetry.length > 0 || act.notes) && (
        <div className="detail-section">
          <span className="detail-section-title">Field Readings &amp; Notes</span>
          {telemetry.length > 0 && (
            <div
              className="card-pad-sm stack-xs text-xs x-fbb9f4"
            >
              {telemetry.map((line, i) => (
                <div key={i} className="tabular-nums">{line}</div>
              ))}
            </div>
          )}
          {act.notes && (
            <div className="text-sm x-433f46">
              {act.notes}
            </div>
          )}
        </div>
      )}

      {/* Inline Flag Input */}
      {isFlagging && (
        <DetailFlagBox
          actId={act.id}
          isSample={act.is_sample}
          flagReason={flagReason}
          onFlagReasonChange={onFlagReasonChange}
          onCancelFlag={onCancelFlag}
          onConfirmFlag={onConfirmFlag}
          onConfirmFlagAndFollowUp={onConfirmFlagAndFollowUp}
        />
      )}

      {/* Supervisor Note */}
      {act.review_note && (
        <div className="alert alert-danger card-pad-xs text-xs">
          <span>
            <b>{isResubmitted ? 'Prior Supervisor Note:' : 'Supervisor Note:'}</b> {act.review_note}
          </span>
        </div>
      )}

      {/* Evidence Photos */}
      {(act.photos_purged_at || (Array.isArray(act.photo_urls) && act.photo_urls.length > 0)) && (
        <div className="detail-section">
          <span className="detail-section-title">
            Field Photos{Array.isArray(act.photo_urls) && act.photo_urls.length > 0 ? ` (${act.photo_urls.length})` : ''}
          </span>
          {act.photos_purged_at ? (
            <div className="text-muted-xs u-font-style-italic">
              Photos auto-purged after retention ({formatShortDayDate(act.photos_purged_at.slice(0, 10))}).
            </div>
          ) : (
            <>
              <div className="detail-photo-grid">
                {act.photo_urls!.map((u, idx) => {
                  const photoSrc = resolveActivityPhotoUrl(u, act.photo_storage_paths?.[idx]);
                  return (
                    <a key={idx} href={photoSrc} target="_blank" rel="noreferrer">
                      <RawImage src={photoSrc} alt={`Field evidence ${idx + 1}`} className="detail-photo-thumb" />
                    </a>
                  );
                })}
              </div>
              {act.photo_hold || act.status === 'flagged' ? (
                <span className="text-secondary-xs u-color-var-warn-fg">
                  {act.photo_hold ? 'Protected by supervisor evidence hold (max 365d)' : 'Flagged log exempt from auto-purge (max 365d)'}
                </span>
              ) : (
                expDays !== null && (
                  <span className={`text-secondary-xs ${expDays <= 5 ? 'x-162747' : 'x-da39a3'}`}>
                    {expDays > 0 ? `Storage auto-expires in ${expDays}d` : 'Photo retention expired — ready to purge'}
                  </span>
                )
              )}
            </>
          )}
        </div>
      )}

      {/* GPS Location & Map Preview */}
      {hasGps && act.gps_lat != null && act.gps_lng != null && (() => {
        const gpsMeta = extractGpsMetadata(act.details);
        const gpsLabel = formatGpsBadgeLabel(act.details);
        const gpsTone =
          gpsMeta.gpsSource === 'map_pin'
            ? 'warn'
            : (gpsMeta.gpsAccuracyM ?? 99) <= 5
              ? 'ok'
              : 'info';
        return (
          <div className="detail-section">
            <div className="row-between-wrap u-gap-6px">
              <span className="detail-section-title">Location Map</span>
              <div className="row-xs">
                {gpsLabel && <Badge size="sm" tone={gpsTone}>{gpsLabel}</Badge>}
                <a
                  href={`https://maps.google.com/?q=${act.gps_lat},${act.gps_lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-bold tabular-nums u-color-var-accent"
                >
                  {act.gps_lat}, {act.gps_lng} ↗
                </a>
              </div>
            </div>
            <MiniLocationMap
              points={[
                {
                  lat: act.gps_lat,
                  lng: act.gps_lng,
                  label: act.site_or_well || area?.name || area?.code || 'Field Location',
                  color: def?.color,
                },
              ]}
              height={170}
              title={`GPS map preview for ${act.site_or_well || area?.code || 'activity'}`}
            />
            <div className="row-between-wrap text-secondary-xs u-gap-6px">
              <span className="tabular-nums">
                Lat {act.gps_lat.toFixed(5)} · Lng {act.gps_lng.toFixed(5)}
              </span>
              <div className="row-xs">
                <a
                  href={`https://www.openstreetmap.org/?mlat=${act.gps_lat}&mlon=${act.gps_lng}#map=17/${act.gps_lat}/${act.gps_lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="u-color-var-accent-font-weight-600"
                >
                  OpenStreetMap ↗
                </a>
                <a
                  href={`https://maps.google.com/?q=${act.gps_lat},${act.gps_lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="u-color-var-accent-font-weight-600"
                >
                  Google Maps ↗
                </a>
              </div>
            </div>
          </div>
        );
      })()}

      {followUps && followUps.length > 0 && opBy && onFulfillJobOrder && (
        <DetailFollowUpSection
          followUps={followUps} opBy={opBy} attemptsByJoId={attemptsByJoId} canLogActivity={Boolean(canLogActivity)}
          canManageFollowUp={Boolean(canManageFollowUp)} onFulfillJobOrder={onFulfillJobOrder}
          onEditFollowUp={onEditFollowUp} onCancelFollowUp={onCancelFollowUp} onReopenFollowUp={onReopenFollowUp} onVerifyFollowUp={onVerifyFollowUp} onReturnFollowUp={onReturnFollowUp}
        />
      )}

      {/* History Timeline */}
      <div className="detail-section">
        <span className="detail-section-title">History Timeline</span>
        <div className="detail-timeline text-xs">
          {reviewer && (
            <div className="detail-timeline-item">
              <span className={`detail-timeline-dot ${reviewer.action === 'verified' ? 'is-ok' : 'is-danger'}`} aria-hidden="true" />
              <div className="font-bold">
                {reviewer.action === 'verified' ? 'Verified' : 'Flagged'} by {reviewer.name}
              </div>
              {reviewer.reviewedAt && (
                <div className="text-secondary-xs tabular-nums">{fmtTimeManila(reviewer.reviewedAt)}</div>
              )}
            </div>
          )}

          {revLoading && (
            <div className="detail-timeline-item">
              <span className="detail-timeline-dot is-warn" aria-hidden="true" />
              <div className="text-secondary-xs">Loading revision history…</div>
            </div>
          )}

          {revisions && revisions.map((rev) => {
            if (rev.correction_reason) return <TimeCorrectionEntry key={rev.id} rev={rev} />;
            const priorLines = formatTelemetryFromRegistry({
              ...act,
              site_or_well: rev.previous_site_or_well,
              notes: rev.previous_notes,
              details: rev.previous_details ?? {},
            });
            return (
              <div key={rev.id} className="detail-timeline-item">
                <span className="detail-timeline-dot is-warn" aria-hidden="true" />
                <div className="font-bold">
                  Revision #{rev.revision_no} · Prior status: {rev.previous_status}
                </div>
                <div className="text-secondary-xs tabular-nums">{fmtTimeManila(rev.created_at)}</div>
                {rev.previous_site_or_well && <div className="text-secondary-xs">Site: {rev.previous_site_or_well}</div>}
                {priorLines.slice(0, 3).map((line, i) => (
                  <div key={i} className="text-secondary-xs">{line}</div>
                ))}
                {rev.previous_notes && <div className="text-secondary-xs">Notes: {rev.previous_notes}</div>}
                {rev.previous_review_note && <div className="text-secondary-xs">Flag note: {rev.previous_review_note}</div>}
              </div>
            );
          })}

          <div className="detail-timeline-item">
            <span className="detail-timeline-dot" aria-hidden="true" />
            <div className="font-bold">
              Submitted by {leadName ?? 'Field Operator'}
            </div>
            <div className="text-secondary-xs tabular-nums">
              {formatShortDayDate(act.activity_date)} · {fmtTimeManila(act.completed_at ?? act.created_at)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Pinned action bar placed in the SlideOver footer for the active activity record. */
export function ActivityDetailFooter({
  act,
  canVerifyActivity,
  currentUserId,
  isAdmin, currentOperatorId,
  canEdit,
  canDelete,
  onVerify,
  onToggleFlag,
  onTogglePhotoHold,
  onPrint,
  onEdit,
  onDelete,
  canCreateFollowUp,
  onCreateFollowUp,
}: ActivityDetailFooterProps) {
  const canVerifyThisRow = canVerifyActivityRow(act, canVerifyActivity, currentUserId, { isAdmin, operatorId: currentOperatorId });
  const specialPrint = getSpecialPrintDef(act.activity_type);
  const canHoldPhotos = Boolean(
    canVerifyActivity &&
      !act.is_sample &&
      !act.photos_purged_at &&
      Array.isArray(act.photo_urls) &&
      act.photo_urls.length > 0 &&
      onTogglePhotoHold,
  );
  const menuItems: DropdownMenuItem[] = [
    ...(canHoldPhotos && onTogglePhotoHold
      ? [{ id: 'hold', label: act.photo_hold ? 'Release Photo Hold' : 'Hold Photos (365d)', onSelect: onTogglePhotoHold }]
      : []),
    ...(specialPrint
      ? [{ id: 'special-print', label: specialPrint.label, onSelect: () => onPrint(specialPrint.mode) }]
      : []),
    ...(canDelete && !isAdmin
      ? [{ id: 'delete', label: 'Delete Log', danger: true, onSelect: onDelete }]
      : []),
  ];

  return (
    <div className="row-between-wrap x-681e66">
      <div className="row-wrap u-gap-6px">
        {canVerifyThisRow && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onVerify}>
            Verify
          </button>
        )}
        {canVerifyActivity && !act.is_sample && act.status !== 'flagged' && (
          <button type="button" className="btn btn-sm btn-danger-soft" onClick={onToggleFlag}>
            Flag
          </button>
        )}
        {canCreateFollowUp && !act.is_sample && onCreateFollowUp && (
          <button type="button" className="btn btn-sm" onClick={onCreateFollowUp}>
            + Follow-up
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={() => onPrint('activity')}>
          Print Report
        </button>
        {canEdit && <button type="button" className="btn btn-sm" onClick={onEdit}>Edit</button>}
        {isAdmin && canDelete && <button type="button" className="btn btn-sm btn-danger-soft" onClick={onDelete}>Delete log</button>}
      </div>
      {menuItems.length > 0 && (
        <DropdownMenu
          size="sm"
          label="⋯"
          ariaLabel="More detail actions"
          align="right"
          items={menuItems}
        />
      )}
    </div>
  );
}
