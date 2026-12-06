'use client';

import Link from 'next/link';
import { BAG_FILTER_ACTIVITY_TYPE } from '@/lib/bag-filter';
import { CHEMICAL_DOSING_ACTIVITY_TYPE } from '@/lib/chemical-dosing';
import { CHLORINE_REFILL_ACTIVITY_TYPE } from '@/lib/chlorine-refill';
import { formatShortDateRange } from '@/lib/date';
import { STOCK_TRANSFER_ACTIVITY_TYPE } from '@/lib/stock-transfer';
import { shiftMonth } from '@/lib/water-loss-tabulation';
import { PageHeader } from '@/components/ui';

const QUICK_LOG_ACTIONS = [
  { activityType: CHEMICAL_DOSING_ACTIVITY_TYPE, label: '+ PAC / Polymer' },
  { activityType: CHLORINE_REFILL_ACTIVITY_TYPE, label: '+ Chlorine' },
  { activityType: STOCK_TRANSFER_ACTIVITY_TYPE, label: '+ Transfer Stock' },
  { activityType: 'backwash', label: '+ MMF Backwash' },
  { activityType: BAG_FILTER_ACTIVITY_TYPE, label: '+ 5 µm Bag Filter' },
  { activityType: 'water_sampling', label: '+ Water Sample' },
  { activityType: 'genset_fuel_refill', label: '+ Genset Fuel' },
] as const;

export interface PaviaPlantHeaderBarProps {
  today: string;
  selectedMonth: string;
  fromDate: string;
  toDate: string;
  customRange: boolean;
  loading: boolean;
  schemaMissing: boolean;
  canLogReadings: boolean;
  canManageCosts: boolean;
  showQuickLog: boolean;
  isCockpitPage: boolean;
  /** True while today's meter reading is still missing; the log button is primary only then. */
  readingDue?: boolean;
  onLogDailyMeters: () => void;
  onOpenConfig: () => void;
  onOpenRates: () => void;
  onExportCsv: () => void;
  onPrint: () => void;
  onQuickLog: (activityType: string) => void;
  onApplyMonth: (month: string) => void;
  onSetCustomRange: (custom: boolean) => void;
  onSetFromDate: (date: string) => void;
  onSetToDate: (date: string) => void;
}

/** Header actions, quick-log buttons, and month/date range controls for the Pavia Plant dashboard. */
export default function PaviaPlantHeaderBar({
  selectedMonth,
  fromDate,
  toDate,
  customRange,
  loading,
  schemaMissing,
  canLogReadings,
  canManageCosts,
  showQuickLog,
  isCockpitPage,
  readingDue = true,
  onLogDailyMeters,
  onOpenConfig,
  onOpenRates,
  onExportCsv,
  onPrint,
  onQuickLog,
  onApplyMonth,
  onSetCustomRange,
  onSetFromDate,
  onSetToDate,
}: PaviaPlantHeaderBarProps) {
  return (
    <div className="card card-pad stack-sm">
      <PageHeader
        title="Pavia Water Treatment Plant — Operations"
        titleAs={isCockpitPage ? 'h1' : 'h2'}
        subtitle="Daily meters, water balance, chemical dosing, backwash and 5 µm bag filter status."
        actions={
          <>
            {canLogReadings && (
              <button
                type="button"
                className={readingDue ? 'btn btn-primary btn-sm' : 'btn btn-sm'}
                disabled={schemaMissing}
                onClick={onLogDailyMeters}
              >
                + Log Daily Meters
              </button>
            )}
            {canManageCosts && (
              <>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={schemaMissing}
                  onClick={onOpenConfig}
                >
                  Plant Settings
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={schemaMissing}
                  onClick={onOpenRates}
                >
                  Cost &amp; Tariff Rates
                </button>
              </>
            )}
            <button type="button" className="btn btn-sm" disabled={loading} onClick={onExportCsv}>
              Export CSV
            </button>
            <button type="button" className="btn btn-sm" disabled={loading} onClick={onPrint}>
              Print / Save PDF
            </button>
            {isCockpitPage ? (
              <Link href="/activities" className="btn btn-sm">
                ← Activities Monitor
              </Link>
            ) : (
              <Link href="/pavia-plant" className="btn btn-sm">
                Open Full Cockpit ↗
              </Link>
            )}
          </>
        }
      />

      {showQuickLog && (
        <div className="field-subpanel stack-xs">
          <div className="text-secondary-xs font-bold">Unified Daily Check-In (Pavia Plant)</div>
          <div className="row-wrap" style={{ gap: 6 }}>
            {QUICK_LOG_ACTIONS.map((qa) => (
              <button
                key={qa.activityType}
                type="button"
                className="btn btn-sm"
                onClick={() => onQuickLog(qa.activityType)}
              >
                {qa.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="row-wrap" style={{ gap: 10, alignItems: 'flex-end' }}>
        <div className="row-wrap" style={{ gap: 4, alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Previous month"
            onClick={() => onApplyMonth(shiftMonth(selectedMonth, -1))}
          >
            ‹
          </button>
          <input
            type="month"
            className="input"
            aria-label="Monitoring month"
            value={selectedMonth}
            onChange={(e) => e.target.value && onApplyMonth(e.target.value)}
            style={{ width: 'auto' }}
          />
          <button
            type="button"
            className="btn btn-sm"
            aria-label="Next month"
            onClick={() => onApplyMonth(shiftMonth(selectedMonth, 1))}
          >
            ›
          </button>
        </div>

        {customRange ? (
          <div className="row-wrap" style={{ gap: 6, alignItems: 'center' }}>
            <input
              type="date"
              className="input"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => e.target.value && onSetFromDate(e.target.value)}
              style={{ width: 'auto' }}
            />
            <span className="text-secondary-xs">to</span>
            <input
              type="date"
              className="input"
              aria-label="To date"
              value={toDate}
              onChange={(e) => e.target.value && onSetToDate(e.target.value)}
              style={{ width: 'auto' }}
            />
          </div>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => onSetCustomRange(true)}>
            Custom range ({formatShortDateRange(fromDate, toDate)})
          </button>
        )}
      </div>
    </div>
  );
}
