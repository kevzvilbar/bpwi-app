import Link from 'next/link';
import { formatShortDayDate } from '@/lib/date';
import { siteHref } from '@/lib/site-detail';
import {
  CONSUMABLE_CATEGORY_LABELS, formatInventoryQtyWithPack, MOVEMENT_TYPE_LABELS,
  type SiteInventorySummary, type StockStatus,
} from '@/lib/inventory';
import { formatConsumableNoteDisplay } from '@/lib/consumable-movement-notes';
import { Badge, EmptyState, type BadgeTone } from '@/components/ui';
import type { SiteDetailViewProps } from './types';

const STOCK_TONE: Record<StockStatus, BadgeTone> = {
  ok: 'ok',
  low: 'warn',
  out: 'danger',
  discrepancy: 'danger',
};

const STOCK_LABEL: Record<StockStatus, string> = {
  ok: 'OK',
  low: 'Low',
  out: 'Out',
  discrepancy: 'Discrepancy',
};

interface StockProps {
  balances: SiteInventorySummary['balances'];
  rollupName?: string | null;
}

export function SiteStock({ balances, rollupName }: StockProps) {
  return (
    <div className="stack-xs">
      {rollupName && (
        <div className="text-secondary-xs">
          Consumable stock &amp; chlorine roll up to{' '}
          <Link
            href={siteHref(rollupName)}
            className="site-detail-link"
          >
            {rollupName}
          </Link>
          .
        </div>
      )}
      {balances.length === 0 ? (
        <EmptyState minHeight={110} title="No consumables stock recorded at this site" />
      ) : (
        <div className="scroll-x">
          <table className="stock-site-table">
            <thead>
              <tr>
                <th>Consumable</th>
                <th>Stock vs. Min</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {balances.map((b) => {
                const threshold = Math.max(0, Number(b.item.low_stock_threshold) || 0);
                const scaleMax = Math.max(threshold * 2, b.balance, 1);
                const fillPct = b.balance <= 0 ? 0 : Math.min(100, Math.max(6, Math.round((b.balance / scaleMax) * 100)));
                const meterTone = b.status === 'ok' ? 'is-ok' : b.status === 'low' ? 'is-warn' : 'is-danger';
                return (
                  <tr key={b.item.id}>
                    <td>
                      <div className="u-font-weight-700">{b.item.name}</div>
                      <div className="text-secondary-xs">
                        {CONSUMABLE_CATEGORY_LABELS[b.item.category]}
                        {b.lastMovementDate ? ` · Last ${formatShortDayDate(b.lastMovementDate)}` : ''}
                      </div>
                    </td>
                    <td>
                      <div className="stock-meter-wrap">
                        <div className="row-between u-gap-6px">
                          <span className="tabular-nums font-bold">
                            {formatInventoryQtyWithPack(b.balance, b.item)}
                          </span>
                          {threshold > 0 && (
                            <span className="tabular-nums text-muted-xs">
                              Min {formatInventoryQtyWithPack(threshold, b.item)}
                            </span>
                          )}
                        </div>
                        <div className="stock-meter-track">
                          <div className={`stock-meter-fill ${meterTone}`} style={{ width: `${fillPct}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="u-white-space-nowrap">
                      <Badge tone={STOCK_TONE[b.status]} size="sm">{STOCK_LABEL[b.status]}</Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function SiteStockMovements({ movements, itemById }: Pick<SiteDetailViewProps, 'movements' | 'itemById'>) {
  if (!movements.length) return null;
  return (
    <section className="card card-pad stack-sm">
      <strong className="u-font-size-15px">Recent Stock Movements</strong>
      <div className="scroll-x">
        <table className="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Consumable</th>
              <th>Type</th>
              <th className="u-text-align-right">Change</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {movements.slice(0, 25).map((m) => {
              const it = itemById[m.item_id];
              const pos = Number(m.quantity_delta) > 0;
              return (
                <tr key={m.id}>
                  <td className="tabular-nums">{formatShortDayDate(m.movement_date)}</td>
                  <td className="u-font-weight-600">{it?.name ?? 'Unknown item'}</td>
                  <td>{MOVEMENT_TYPE_LABELS[m.movement_type]}</td>
                  <td className={`tabular-nums font-bold site-stock-change${pos ? ' is-positive' : ''}`}>
                    {pos ? '+' : ''}{formatInventoryQtyWithPack(Number(m.quantity_delta), it)}
                  </td>
                  <td className="text-secondary-xs">{formatConsumableNoteDisplay(m.notes) ?? m.reference_no ?? '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
