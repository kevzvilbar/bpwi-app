import { conflictLabel } from '@/lib/change-request-conflicts';
import type { ChangeRequestSnap } from './ChangeRequestDialogs';
import ChangeRequestMobileCards, { type ChangeRequestItemsProps } from './ChangeRequestMobileCards';

export default function ChangeRequestItems(props: ChangeRequestItemsProps) {
  const {
    request, items, openItems, selected, selectedOpenIds, canAct, busy, opMap, isOpenItem,
    categoryLabel, renderDate, renderSnapshot, renderProposed, renderLive,
    onToggleAll, onToggleItem, onOpenOverrideDialog,
  } = props;

  return (
    <>
      <div className="responsive-table-wrap scroll-x request-table-wrap">
        <table className="data-table data-table-sticky request-table">
          <thead>
            <tr>
              {canAct && (
                <th className="request-select-column">
                  <input
                    type="checkbox"
                    aria-label="Select all open items"
                    checked={openItems.length > 0 && selectedOpenIds.length === openItems.length}
                    onChange={onToggleAll}
                  />
                </th>
              )}
              <th>Category</th>
              <th>Operator</th>
              <th>Date</th>
              <th>When proposed</th>
              <th>Proposed change</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const opName = item.operator_id ? (opMap.get(item.operator_id) ?? 'Unknown Operator') : item.target_table === 'pm_tasks' ? 'See assignees' : 'N/A';
              const isConflict = item.status === 'conflict';
              const isItemOpen = isOpenItem(item);
              const isSelected = isItemOpen && selected.has(item.id);

              return (
                <tr
                  key={item.id}
                  data-state={isConflict ? 'conflict' : isSelected ? 'selected' : undefined}
                >
                  {canAct && (
                    <td>
                      {isItemOpen ? (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => onToggleItem(item.id)}
                          aria-label={`Select item for ${opName} on ${item.schedule_date ?? 'n/a'}`}
                        />
                      ) : null}
                    </td>
                  )}
                  <td className="request-category">{categoryLabel(item.target_table)}</td>
                  <td className="request-operator">{opName}</td>
                  <td className="request-date">{renderDate(item)}</td>
                  <td>{renderSnapshot(item, item.original_state as ChangeRequestSnap | null, 'Empty cell')}</td>
                  <td>
                    {renderProposed(item)}
                    {item.notes && <div className="request-detail">Note: {item.notes}</div>}
                  </td>
                  <td>
                    {isConflict ? (
                      <div className="request-conflict">
                        <span className="request-conflict-label">
                          Conflict: {conflictLabel(item.conflict_reason)}
                        </span>
                        {item.conflict_reason && <span className="request-live">Now: {renderLive(item)}</span>}
                        {canAct && (
                          <button type="button" className="btn request-inspect" disabled={busy} onClick={() => onOpenOverrideDialog({ request, item })}>
                            {item.conflict_reason === 'target_missing' ? 'Discard…' : 'Review & override…'}
                          </button>
                        )}
                      </div>
                    ) : item.status === 'approved' ? (
                      <span className="u-color-var-ok-fg-font-weight-700">Approved</span>
                    ) : item.status === 'rejected' ? (
                      <div>
                        <span className="u-color-var-danger-font-weight-700">Rejected</span>
                        {item.rejection_reason && <div className="request-detail">{item.rejection_reason}</div>}
                      </div>
                    ) : (
                      <span className="u-color-var-text-secondary">Pending</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ChangeRequestMobileCards {...props} />
    </>
  );
}
