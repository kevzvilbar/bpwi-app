'use client';

import type { ReactNode } from 'react';
import type { ChangeRequest, ChangeRequestItem } from '@/lib/profile';
import { Badge } from '@/components/ui';
import type { ChangeRequestSnap, OverrideDialog } from '@/components/ChangeRequestDialogs';

export type ChangeRequestItemsProps = {
  request: ChangeRequest;
  items: ChangeRequestItem[];
  openItems: ChangeRequestItem[];
  selected: Set<string>;
  selectedOpenIds: string[];
  canAct: boolean;
  busy: boolean;
  opMap: Map<string, string>;
  isOpenItem: (item: ChangeRequestItem) => boolean;
  categoryLabel: (t: ChangeRequestItem['target_table']) => string;
  renderDate: (item: ChangeRequestItem) => string;
  renderSnapshot: (item: ChangeRequestItem, s: ChangeRequestSnap | null | undefined, emptyLabel: string) => ReactNode;
  renderProposed: (item: ChangeRequestItem) => ReactNode;
  renderLive: (item: ChangeRequestItem) => ReactNode;
  onToggleAll: () => void;
  onToggleItem: (itemId: string) => void;
  onOpenOverrideDialog: (dialog: OverrideDialog) => void;
};

/** Mobile card view for proposed change request items (<= 640px). */
export default function ChangeRequestMobileCards({
  request,
  items,
  openItems,
  selected,
  selectedOpenIds,
  canAct,
  busy,
  opMap,
  isOpenItem,
  categoryLabel,
  renderDate,
  renderSnapshot,
  renderProposed,
  renderLive,
  onToggleAll,
  onToggleItem,
  onOpenOverrideDialog,
}: ChangeRequestItemsProps) {
  return (
    <div className="responsive-cards">
      {canAct && openItems.length > 1 && (
        <label className="request-select-all">
          <input
            type="checkbox"
            aria-label="Select all open items (mobile)"
            checked={openItems.length > 0 && selectedOpenIds.length === openItems.length}
            onChange={onToggleAll}
          />
          Select all open items ({openItems.length})
        </label>
      )}
      {items.map((item) => {
        const opName = item.operator_id
          ? (opMap.get(item.operator_id) ?? 'Unknown Operator')
          : item.target_table === 'pm_tasks'
            ? 'See assignees'
            : 'N/A';
        const isConflict = item.status === 'conflict';
        const isItemOpen = isOpenItem(item);
        const isSelected = isItemOpen && selected.has(item.id);
        const mobileConflictNote =
          item.conflict_reason === 'target_missing'
            ? 'Live record no longer exists'
            : item.conflict_reason === 'changed'
              ? 'Modified on live schedule'
              : 'Flagged by server';

        return (
          <div
            key={`m-${item.id}`}
            className="request-item"
            data-state={isConflict ? 'conflict' : isSelected ? 'selected' : undefined}
          >
            <div className="request-item-header">
              <div className="request-item-category">
                {canAct && isItemOpen && (
                  <label className="request-item-select">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onToggleItem(item.id)}
                      aria-label={`Select mobile item for ${opName} on ${item.schedule_date ?? 'n/a'}`}
                    />
                  </label>
                )}
                <Badge size="sm" tone="neutral">{categoryLabel(item.target_table)}</Badge>
              </div>
              {isConflict ? (
                <Badge size="sm" tone="warn">Conflict</Badge>
              ) : item.status === 'approved' ? (
                <Badge size="sm" tone="ok">Approved</Badge>
              ) : item.status === 'rejected' ? (
                <Badge size="sm" tone="danger">Rejected</Badge>
              ) : (
                <Badge size="sm" tone="neutral">Pending</Badge>
              )}
            </div>

            <div className="u-display-grid-gap-2px">
              <div className="request-item-operator">{opName}</div>
              <div className="request-item-date">{renderDate(item)}</div>
            </div>

            <div className="request-comparison">
              <div className="u-display-grid-gap-2px">
                <span className="request-comparison-label">When proposed</span>
                <div>{renderSnapshot(item, item.original_state as ChangeRequestSnap | null, 'Empty cell')}</div>
              </div>
              <div className="u-display-grid-gap-2px">
                <span className="request-comparison-label">Proposed change</span>
                <div>{renderProposed(item)}</div>
                {item.notes && <div className="request-item-note">Note: {item.notes}</div>}
              </div>
            </div>

            {isConflict && (
              <div className="u-display-grid-gap-6px">
                <div className="request-item-warning">{mobileConflictNote}</div>
                {item.conflict_reason && (
                  <div className="u-font-size-12px">
                    <span className="u-color-var-text-secondary">Now: </span>
                    {renderLive(item)}
                  </div>
                )}
                {canAct && (
                  <button
                    type="button"
                    className="btn u-width-100"
                    disabled={busy}
                    onClick={() => onOpenOverrideDialog({ request, item })}
                  >
                    {item.conflict_reason === 'target_missing' ? 'Inspect & discard…' : 'Inspect & override…'}
                  </button>
                )}
              </div>
            )}

            {item.status === 'rejected' && item.rejection_reason && (
              <div className="u-color-var-danger-font-size-12px">
                Reason: {item.rejection_reason}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
