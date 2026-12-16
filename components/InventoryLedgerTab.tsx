'use client';

import { Badge, EmptyState, SegmentedTabs } from '@/components/ui';
import { formatShortDayDate } from '@/lib/date';
import {
  formatInventoryQtyWithPack,
  isAutoSyncedMovement,
  isEditableManualMovement,
  MOVEMENT_TYPE_LABELS,
  type ConsumableItemRow,
  type ConsumableMovementRow,
} from '@/lib/inventory';
import { formatConsumableNoteDisplay } from '@/lib/consumable-movement-notes';

interface InventoryLedgerTabProps {
  items: ConsumableItemRow[];
  itemById: Map<string, ConsumableItemRow>;
  filteredLedger: ConsumableMovementRow[];
  movementsCount: number;
  totalMovements: number;
  loadingLedger: boolean;
  loadingMore: boolean;
  ledgerSource: 'all' | 'auto' | 'manual';
  ledgerItemId: string;
  userNameById: Record<string, string>;
  canManage: boolean;
  onChangeLedgerSource: (value: 'all' | 'auto' | 'manual') => void;
  onChangeLedgerItemId: (value: string) => void;
  onEditMovement?: (movement: ConsumableMovementRow) => void;
  onDeleteMovement?: (movement: ConsumableMovementRow) => void;
  onLoadMore: () => void;
}

/** Displays filterable inventory movement cards (mobile), table (desktop), and pagination controls. */
export default function InventoryLedgerTab(p: InventoryLedgerTabProps) {
  function renderRowActions(m: ConsumableMovementRow) {
    if (!p.canManage) return null;
    if (isAutoSyncedMovement(m)) {
      return (
        <span
          className="text-muted-xs"
          title="Auto-synced from field activity — edit or delete the source activity log instead"
        >
          Auto · Edit in Log
        </span>
      );
    }
    if (isEditableManualMovement(m)) {
      return (
        <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn btn-xs"
            aria-label={`Edit movement at ${m.site_name}`}
            onClick={() => p.onEditMovement?.(m)}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn btn-xs btn-danger-soft"
            aria-label={`Delete movement at ${m.site_name}`}
            onClick={() => p.onDeleteMovement?.(m)}
          >
            Delete
          </button>
        </div>
      );
    }
    const isPaired = Boolean(m.transfer_group_id);
    return (
      <button
        type="button"
        className="btn btn-xs btn-danger-soft"
        aria-label={`${isPaired ? 'Delete transfer' : 'Delete movement'} at ${m.site_name}`}
        title={
          isPaired
            ? 'Delete both paired transfer legs together and re-enter if a correction is needed'
            : 'Delete manual transfer entry'
        }
        onClick={() => p.onDeleteMovement?.(m)}
      >
        {isPaired ? 'Delete Transfer' : 'Delete'}
      </button>
    );
  }
  return (
    <div className="card card-pad-sm stack-sm">
      <div className="row-wrap">
        <SegmentedTabs
          ariaLabel="Filter ledger source"
          size="sm"
          value={p.ledgerSource}
          onChange={p.onChangeLedgerSource}
          items={[
            { id: 'all', label: 'All Movements' },
            { id: 'auto', label: 'Auto from Logs' },
            { id: 'manual', label: 'Manual Entries' },
          ]}
        />
        <select
          className="input u-7527bef"
          aria-label="Filter ledger by item"
          value={p.ledgerItemId}
          onChange={(e) => p.onChangeLedgerItemId(e.target.value)}
        >
          <option value="all">All Consumables</option>
          {p.items.map((it) => (
            <option key={it.id} value={it.id}>
              {it.name}
            </option>
          ))}
        </select>
      </div>

      {p.loadingLedger && p.filteredLedger.length === 0 ? (
        <EmptyState title="Searching movements…" />
      ) : p.filteredLedger.length === 0 ? (
        <EmptyState title="No movements match these filters" />
      ) : (
        <>
          <div className="responsive-cards">
            {p.filteredLedger.map((m) => {
              const it = p.itemById.get(m.item_id);
              const isPositive = Number(m.quantity_delta) > 0;
              const isAuto =
                Boolean(m.activity_id) ||
                m.movement_type === 'activity_usage' ||
                m.movement_type === 'activity_delivery';
              const typeLabel =
                m.activity_id && (m.movement_type === 'transfer_out' || m.movement_type === 'transfer_in')
                  ? `${MOVEMENT_TYPE_LABELS[m.movement_type]} (Field)`
                  : MOVEMENT_TYPE_LABELS[m.movement_type];
              const who = m.created_by ? (p.userNameById[m.created_by] ?? 'Staff') : '';
              const refWho = [m.reference_no, who].filter(Boolean).join(' · ');
              const displayNote = formatConsumableNoteDisplay(m.notes);
              return (
                <div
                  key={`card-${m.id}`}
                  className="card-pad-sm stack-xs"
                  style={{
                    borderRadius: 8,
                    border: '1px solid var(--border-light)',
                    background: 'var(--surface-muted)',
                  }}
                >
                  <div className="row-between" style={{ alignItems: 'flex-start' }}>
                    <div className="u-min-width-0">
                      <div className="font-bold u-font-size-13px">{m.site_name}</div>
                      <div className="text-secondary-xs">{it?.name ?? 'Unknown item'}</div>
                    </div>
                    <div
                      className="tabular-nums font-bold"
                      style={{
                        fontSize: 14,
                        color: isPositive ? 'var(--ok-fg)' : 'var(--danger)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {isPositive ? '+' : ''}
                      {formatInventoryQtyWithPack(Number(m.quantity_delta), it)}
                    </div>
                  </div>
                  <div className="row-between-wrap">
                    <Badge tone={isAuto ? 'info' : isPositive ? 'ok' : 'warn'} size="sm">
                      {typeLabel}
                    </Badge>
                    <span className="tabular-nums text-secondary-xs" title={m.movement_date}>
                      {formatShortDayDate(m.movement_date)}
                    </span>
                  </div>
                  {refWho && (
                    <div className="text-secondary-xs">
                      Ref / By: {refWho}
                    </div>
                  )}
                  {displayNote && (
                    <div className="text-secondary-xs">
                      {displayNote}
                    </div>
                  )}
                  {p.canManage && (
                    <div className="row-end" style={{ paddingTop: 2 }}>
                      {renderRowActions(m)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="responsive-table-wrap scroll-x">
            <table className="data-table data-table-sticky">
              <thead>
                <tr className="u-text-align-left">
                  <th>Date</th>
                  <th>Site / Well</th>
                  <th>Consumable</th>
                  <th>Type</th>
                  <th className="u-text-align-right">Change</th>
                  <th>Ref / By</th>
                  <th>Notes</th>
                  {p.canManage && <th className="u-text-align-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {p.filteredLedger.map((m) => {
                  const it = p.itemById.get(m.item_id);
                  const isPositive = Number(m.quantity_delta) > 0;
                  const isAuto =
                    Boolean(m.activity_id) ||
                    m.movement_type === 'activity_usage' ||
                    m.movement_type === 'activity_delivery';
                  const typeLabel =
                    m.activity_id && (m.movement_type === 'transfer_out' || m.movement_type === 'transfer_in')
                      ? `${MOVEMENT_TYPE_LABELS[m.movement_type]} (Field)`
                      : MOVEMENT_TYPE_LABELS[m.movement_type];
                  const who = m.created_by ? (p.userNameById[m.created_by] ?? 'Staff') : '';
                  return (
                    <tr key={m.id}>
                      <td className="tabular-nums u-white-space-nowrap" title={m.movement_date}>
                        {formatShortDayDate(m.movement_date)}
                      </td>
                      <td className="u-font-weight-600">{m.site_name}</td>
                      <td>{it?.name ?? 'Unknown item'}</td>
                      <td>
                        <Badge tone={isAuto ? 'info' : isPositive ? 'ok' : 'warn'} size="sm">
                          {typeLabel}
                        </Badge>
                      </td>
                      <td
                        className="tabular-nums"
                        style={{
                          textAlign: 'right',
                          fontWeight: 700,
                          color: isPositive ? 'var(--ok-fg)' : 'var(--danger)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {isPositive ? '+' : ''}
                        {formatInventoryQtyWithPack(Number(m.quantity_delta), it)}
                      </td>
                      <td className="u-color-var-text-secondary">
                        {[m.reference_no, who].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="u-color-var-text-secondary">{formatConsumableNoteDisplay(m.notes) ?? '—'}</td>
                      {p.canManage && (
                        <td className="u-7783fdb">
                          {renderRowActions(m)}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {p.movementsCount < p.totalMovements && (
            <div className="row-between-wrap u-padding-top-4px">
              <span className="text-secondary-xs">
                Showing {p.movementsCount} of {p.totalMovements} movements
              </span>
              <button type="button" className="btn btn-sm" onClick={p.onLoadMore} disabled={p.loadingMore}>
                {p.loadingMore ? 'Loading…' : 'Load more movements'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
