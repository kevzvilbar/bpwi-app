'use client';

import type { DailyActivityRow, JobOrderRow } from '@/lib/activity-types';
import {
  canDirectCloseJobOrder,
  canOperatorSubmitJobOrder,
  canReopenJobOrder,
  canVerifyJobOrder,
  isOpenJobOrderStatus,
} from '@/lib/job-order-reopen';
import { computeJobOrderSlaStatus, findJobOrderSlaByActivityType, formatSlaDurationLabel } from '@/lib/job-order-sla';
import { canEditLogRow } from '@/lib/sample-logs';
import { Badge, DropdownMenu, type DropdownMenuItem } from '@/components/ui';
import { SampleBadge } from '@/components/SampleBadge';

interface JobOrderListViewProps {
  jobOrders: readonly JobOrderRow[];
  role?: string;
  userId: string;
  allowsRealDispatch: boolean;
  canLogActivity: boolean;
  canLogSample: boolean;
  opBy: Map<string, { id: string; full_name: string }>;
  areaBy: Map<string, { id: string; code: string; name: string | null }>;
  attemptsByJoId?: Map<string, DailyActivityRow[]>;
  onFulfillJobOrder: (jo: JobOrderRow) => void;
  onUpdateStatus: (jo: JobOrderRow, nextStatus: JobOrderRow['status']) => void;
  onCompleteOrPromptSla: (jo: JobOrderRow, isOverdue: boolean) => void;
  onEditJobOrder?: (jo: JobOrderRow) => void;
  onReopenJobOrder?: (jo: JobOrderRow) => void;
  onPrintJobOrder: (jo: JobOrderRow) => void;
}

export default function JobOrderListView({
  jobOrders,
  role,
  userId,
  allowsRealDispatch,
  canLogActivity,
  canLogSample,
  opBy,
  areaBy,
  attemptsByJoId,
  onFulfillJobOrder,
  onUpdateStatus,
  onCompleteOrPromptSla,
  onEditJobOrder,
  onReopenJobOrder,
  onPrintJobOrder,
}: JobOrderListViewProps) {
  return (
    <div className="card activity-list" role="region" aria-label="Job orders list">
      <div className="jo-list-header">
        <span>JO #</span>
        <span>Task / Site</span>
        <span>Assigned</span>
        <span>Status / SLA</span>
        <span className="u-text-align-right">Actions</span>
      </div>
      {jobOrders.map((jo) => {
        const area = jo.area_code_id ? areaBy.get(jo.area_code_id) : undefined;
        const crew = (jo.assigned_operator_ids ?? []).map((id) => opBy.get(id)?.full_name).filter(Boolean);
        const slaStatus = computeJobOrderSlaStatus(jo);
        const matchedSla = findJobOrderSlaByActivityType(jo.activity_type);
        const slaTargetText = formatSlaDurationLabel(jo.estimated_hours ?? matchedSla?.slaHours ?? null);
        const badgeTone =
          slaStatus.state === 'met'
            ? 'ok'
            : slaStatus.state === 'breached_open' || slaStatus.state === 'breached_closed'
              ? 'danger'
              : slaStatus.state === 'at_risk'
                ? 'warn'
                : jo.status === 'in_progress' || jo.status === 'submitted'
                  ? 'info'
                  : jo.status === 'pending'
                    ? 'warn'
                    : jo.status === 'completed'
                      ? 'ok'
                      : 'neutral';
        const canEditThisJo = canEditLogRow(role, jo) || (allowsRealDispatch && !jo.is_sample);
        const canVerifyThisJo = canVerifyJobOrder(jo, role, userId);
        const canDirectClose = canDirectCloseJobOrder(jo, role, canLogSample, userId);
        const canSubmitJo = canOperatorSubmitJobOrder(jo, role);
        const attemptCount = attemptsByJoId?.get(jo.id)?.length ?? 0;

        const menuItems: DropdownMenuItem[] = [
          ...(jo.status === 'pending' && canEditThisJo
            ? [{ id: 'start', label: 'Start Work', onSelect: () => onUpdateStatus(jo, 'in_progress') }]
            : []),
          ...(isOpenJobOrderStatus(jo.status) && canEditThisJo && onEditJobOrder
            ? [{ id: 'edit', label: 'Edit', onSelect: () => onEditJobOrder(jo) }]
            : []),
          ...(canDirectClose
            ? [{ id: 'complete', label: 'Complete JO', onSelect: () => onCompleteOrPromptSla(jo, slaStatus.isOverdue) }]
            : []),
          { id: 'print', label: 'Print JO', onSelect: () => onPrintJobOrder(jo) },
        ];

        return (
          <div key={jo.id} className="jo-list-row">
            <div className="jo-list-num stack-xs">
              <strong className="u-font-size-13-5px">{jo.jo_number}</strong>
              <div className="row-wrap u-gap-6px">
                <Badge size="sm" tone={jo.priority === 'high' ? 'danger' : jo.priority === 'medium' ? 'warn' : 'info'}>
                  {jo.priority.toUpperCase()}
                </Badge>
                {jo.source_activity_id && <Badge size="sm" tone="info">Follow-up</Badge>}
                {jo.is_sample && <SampleBadge expiresAt={jo.sample_expires_at} />}
              </div>
            </div>

            <div className="jo-list-main stack-xs">
              <div className="text-sm font-bold">{jo.title}</div>
              <div className="text-secondary-xs">
                {area ? `${area.code}${area.name ? ` · ${area.name}` : ''}` : 'General'}
                {jo.site_or_well ? ` · ${jo.site_or_well}` : ''}
                {jo.block_lot ? ` · ${jo.block_lot}` : ''}
                {jo.account_number || jo.account_name ? ` · ${[jo.account_number, jo.account_name].filter(Boolean).join(' · ')}` : ''}
              </div>
              {jo.description && <div className="text-secondary-xs">{jo.description}</div>}
              {attemptCount > 0 && (
                <div className="text-secondary-xs">
                  <b>{attemptCount}</b> logged repair {attemptCount === 1 ? 'attempt' : 'attempts'}
                </div>
              )}
            </div>

            <div className="jo-list-crew text-secondary-xs">
              <b>{crew.length > 0 ? crew.join(', ') : 'Unassigned'}</b>
            </div>

            <div className="jo-list-status stack-xs">
              <Badge size="sm" tone={badgeTone}>
                {slaStatus.badgeLabel}
              </Badge>
              <span className="text-secondary-xs">
                {slaStatus.detailLabel} · {slaTargetText}
              </span>
            </div>

            <div className="jo-list-actions">
              {canLogActivity && (jo.status === 'pending' || jo.status === 'in_progress') && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onFulfillJobOrder(jo)}>
                  Fulfill &amp; Log
                </button>
              )}
              {canSubmitJo && (
                <button type="button" className="btn btn-sm" onClick={() => onUpdateStatus(jo, 'submitted')}>
                  Submit JO
                </button>
              )}
              {canVerifyThisJo && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onCompleteOrPromptSla(jo, slaStatus.isOverdue)}>
                  Verify &amp; Close
                </button>
              )}
              {canVerifyThisJo && (
                <button type="button" className="btn btn-sm" onClick={() => onUpdateStatus(jo, 'in_progress')}>
                  Return
                </button>
              )}
              {onReopenJobOrder && canReopenJobOrder(jo, role, userId) && (
                <button type="button" className="btn btn-sm" onClick={() => onReopenJobOrder(jo)}>
                  Reopen JO
                </button>
              )}
              <DropdownMenu size="sm" label="⋯" ariaLabel={`More actions for ${jo.jo_number}`} align="right" items={menuItems} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
