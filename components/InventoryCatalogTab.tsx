'use client';

import { Badge, EmptyState } from '@/components/ui';
import {
  CONSUMABLE_CATEGORY_LABELS,
  formatInventoryQtyWithPack,
  formatPhpCurrency,
  type ConsumableItemRow,
} from '@/lib/inventory';

interface InventoryCatalogTabProps {
  items: ConsumableItemRow[];
  canManage: boolean;
  onEditItem: (item: ConsumableItemRow) => void;
  onToggleItemActive: (item: ConsumableItemRow) => void;
}

/** Displays consumable definitions, thresholds, and archive/restore actions. */
export default function InventoryCatalogTab(p: InventoryCatalogTabProps) {
  return (
    <div className="card u-8b82064">
      {p.items.length === 0 ? (
        <EmptyState title="No consumables defined yet" />
      ) : (
        <>
          <div className="responsive-cards">
            {p.items.map((it) => (
              <div
                key={`card-${it.id}`}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border-light)',
                  background: 'var(--surface-muted)',
                  display: 'grid',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div className="u-min-width-0">
                    <div className="u-font-size-13-5px-font-weight-700">{it.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {CONSUMABLE_CATEGORY_LABELS[it.category]} · Unit: {it.unit} · Min {formatInventoryQtyWithPack(Number(it.low_stock_threshold), it)}
                      {p.canManage && (
                        <> · Cost: <strong>{formatPhpCurrency(Number(it.unit_cost ?? 0))}/{it.unit}</strong></>
                      )}
                    </div>
                  </div>
                  <Badge tone={it.is_active ? 'ok' : 'neutral'} size="sm">
                    {it.is_active ? 'Active' : 'Archived'}
                  </Badge>
                </div>
                {p.canManage && (
                  <div className="u-180d237">
                    <button type="button" className="btn btn-sm" onClick={() => p.onEditItem(it)}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-sm" onClick={() => p.onToggleItemActive(it)}>
                      {it.is_active ? 'Archive' : 'Restore'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="responsive-table-wrap scroll-x">
            <table className="data-table data-table-sticky">
              <thead>
                <tr className="u-text-align-left">
                  <th>Consumable</th>
                  <th>Category</th>
                  <th>Unit</th>
                  <th>Low Threshold / Site</th>
                  {p.canManage && <th className="u-text-align-right">Unit Cost (₱)</th>}
                  <th>Status</th>
                  {p.canManage && <th className="u-text-align-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {p.items.map((it) => (
                  <tr key={it.id}>
                    <td className="u-font-weight-700">{it.name}</td>
                    <td>{CONSUMABLE_CATEGORY_LABELS[it.category]}</td>
                    <td>{it.unit}</td>
                    <td className="tabular-nums">
                      {formatInventoryQtyWithPack(Number(it.low_stock_threshold), it)}
                    </td>
                    {p.canManage && (
                      <td className="tabular-nums u-text-align-right">
                        {formatPhpCurrency(Number(it.unit_cost ?? 0))}
                      </td>
                    )}
                    <td>
                      <Badge tone={it.is_active ? 'ok' : 'neutral'} size="sm">
                        {it.is_active ? 'Active' : 'Archived'}
                      </Badge>
                    </td>
                    {p.canManage && (
                      <td className="u-text-align-right">
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button type="button" className="btn btn-sm" onClick={() => p.onEditItem(it)}>
                            Edit
                          </button>
                          <button type="button" className="btn btn-sm" onClick={() => p.onToggleItemActive(it)}>
                            {it.is_active ? 'Archive' : 'Restore'}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
