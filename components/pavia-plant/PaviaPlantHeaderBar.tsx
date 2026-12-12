'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BAG_FILTER_ACTIVITY_TYPE } from '@/lib/bag-filter';
import { CHEMICAL_DOSING_ACTIVITY_TYPE } from '@/lib/chemical-dosing';
import { CHLORINE_REFILL_ACTIVITY_TYPE } from '@/lib/chlorine-refill';
import { DESLUDGING_ACTIVITY_TYPE } from '@/lib/desludging';
import { formatShortDateRange } from '@/lib/date';
import { STOCK_TRANSFER_ACTIVITY_TYPE } from '@/lib/stock-transfer';
import { PLANT_METER_REPAIR_ACTIVITY_TYPE } from '@/lib/activities/plant-meter-repair';
import { shiftMonth } from '@/lib/water-loss-tabulation';
import { DatePickerButton, DropdownMenu, PageHeader, SlideOver } from '@/components/ui';

const QUICK_LOG_ACTIONS = [
  { activityType: CHEMICAL_DOSING_ACTIVITY_TYPE, label: '+ PAC / Polymer' },
  { activityType: CHLORINE_REFILL_ACTIVITY_TYPE, label: '+ Chlorine' },
  { activityType: STOCK_TRANSFER_ACTIVITY_TYPE, label: '+ Transfer Stock' },
  { activityType: 'backwash', label: '+ MMF Backwash' },
  { activityType: DESLUDGING_ACTIVITY_TYPE, label: '+ Desludging' },
  { activityType: BAG_FILTER_ACTIVITY_TYPE, label: '+ 5 µm Bag Filter / Wash' },
  { activityType: 'water_sampling', label: '+ Water Sample' },
  { activityType: 'genset_fuel_refill', label: '+ Genset Fuel' },
  { activityType: PLANT_METER_REPAIR_ACTIVITY_TYPE, label: '+ Meter Repair' },
] as const;

// The four logs plant operators file most often stay one tap away; the rest sit behind a single "+ Log activity"
// menu (desktop) or an "Other activities" group (phone sheet) so nine equal buttons stop competing for attention.
const PRIMARY_QUICK_LOG_TYPES: ReadonlySet<string> = new Set([
  CHEMICAL_DOSING_ACTIVITY_TYPE,
  CHLORINE_REFILL_ACTIVITY_TYPE,
  'backwash',
  'water_sampling',
]);
const PRIMARY_QUICK_LOG_ACTIONS = QUICK_LOG_ACTIONS.filter((qa) => PRIMARY_QUICK_LOG_TYPES.has(qa.activityType));
const OTHER_QUICK_LOG_ACTIONS = QUICK_LOG_ACTIONS.filter((qa) => !PRIMARY_QUICK_LOG_TYPES.has(qa.activityType));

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
  /** Opens the dedicated pump frequency monitoring window. */
  onOpenPumpMonitor?: () => void;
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
  today,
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
  onLogDailyMeters,
  onOpenConfig,
  onOpenRates,
  onOpenPumpMonitor,
  onExportCsv,
  onPrint,
  onQuickLog,
  onApplyMonth,
  onSetCustomRange,
  onSetFromDate,
  onSetToDate,
}: PaviaPlantHeaderBarProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <div className="card card-pad stack-sm card-allow-fixed">
      <PageHeader
        className="pavia-page-header"
        title="Pavia Water Treatment Plant — Operations"
        titleAs={isCockpitPage ? 'h1' : 'h2'}
        subtitle="Daily meters, water balance, chemical dosing, backwash and 5 µm bag filter status."
        actions={
          <>
            {canLogReadings && (
              <span className="pavia-log-cta-wrap">
                <button
                  type="button"
                  className="btn btn-primary btn-sm pavia-log-cta-btn"
                  disabled={schemaMissing}
                  onClick={onLogDailyMeters}
                >
                  + Log Daily Meters
                </button>
              </span>
            )}
            <button
              type="button"
              className="btn btn-sm mobile-only-block"
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(true)}
            >
              More
            </button>
            <span className="desktop-only-flex">
              {canManageCosts ? (
                // Occasional Head/Admin set-up tasks live in one menu so the header keeps only daily actions.
                <DropdownMenu
                  label="Plant settings"
                  ariaLabel="Plant settings and monitors"
                  size="sm"
                  items={[
                    { id: 'config', label: 'Plant configuration', disabled: schemaMissing, onSelect: onOpenConfig },
                    { id: 'rates', label: 'Cost & tariff rates', disabled: schemaMissing, onSelect: onOpenRates },
                    { id: 'pump', label: 'Pump frequency monitor', hidden: !onOpenPumpMonitor, onSelect: () => onOpenPumpMonitor?.() },
                  ]}
                />
              ) : (
                onOpenPumpMonitor && (
                  <button type="button" className="btn btn-sm" onClick={onOpenPumpMonitor}>
                    Pump Frequency
                  </button>
                )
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
            </span>
          </>
        }
      />

      {showQuickLog && (
        <div className="field-subpanel stack-xs desktop-only">
          <div className="text-secondary-xs font-bold">Unified Daily Check-In (Pavia Plant)</div>
          <div className="row-wrap" style={{ gap: 6 }}>
            {PRIMARY_QUICK_LOG_ACTIONS.map((qa) => (
              <button
                key={qa.activityType}
                type="button"
                className="btn btn-sm"
                onClick={() => onQuickLog(qa.activityType)}
              >
                {qa.label}
              </button>
            ))}
            <DropdownMenu
              label="+ Log activity"
              ariaLabel="Log another Pavia Plant activity"
              align="left"
              size="sm"
              items={OTHER_QUICK_LOG_ACTIONS.map((qa) => ({
                id: qa.activityType,
                label: qa.label.replace(/^\+\s*/, ''),
                onSelect: () => onQuickLog(qa.activityType),
              }))}
            />
          </div>
        </div>
      )}

      <SlideOver
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Pavia Plant Tools & Actions"
        titleId="pavia-more-sheet-title"
        size="sm"
      >
        <div className="stack-md">
          {showQuickLog && (
            <div className="stack-xs">
              <div className="text-secondary-xs font-bold">Unified Daily Check-In</div>
              <div className="grid-2" style={{ gap: 8 }}>
                {PRIMARY_QUICK_LOG_ACTIONS.map((qa) => (
                  <button
                    key={qa.activityType}
                    type="button"
                    className="btn"
                    onClick={() => {
                      setMoreOpen(false);
                      onQuickLog(qa.activityType);
                    }}
                  >
                    {qa.label}
                  </button>
                ))}
              </div>
              <div className="text-secondary-xs font-bold">Other activities</div>
              <div className="pavia-sheet-grid">
                {OTHER_QUICK_LOG_ACTIONS.map((qa) => (
                  <button
                    key={qa.activityType}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setMoreOpen(false);
                      onQuickLog(qa.activityType);
                    }}
                  >
                    {qa.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="stack-xs">
            <div className="text-secondary-xs font-bold">Plant Actions</div>
            {canManageCosts && (
              <>
                <button
                  type="button"
                  className="btn w-full"
                  disabled={schemaMissing}
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenConfig();
                  }}
                >
                  Plant Settings
                </button>
                <button
                  type="button"
                  className="btn w-full"
                  disabled={schemaMissing}
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenRates();
                  }}
                >
                  Cost &amp; Tariff Rates
                </button>
              </>
            )}
            {onOpenPumpMonitor && (
              <button
                type="button"
                className="btn w-full"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenPumpMonitor();
                }}
              >
                Pump Frequency
              </button>
            )}
            <button
              type="button"
              className="btn w-full"
              disabled={loading}
              onClick={() => {
                setMoreOpen(false);
                onExportCsv();
              }}
            >
              Export CSV
            </button>
            <button
              type="button"
              className="btn w-full"
              disabled={loading}
              onClick={() => {
                setMoreOpen(false);
                onPrint();
              }}
            >
              Print / Save PDF
            </button>
            {!customRange && (
              <button
                type="button"
                className="btn w-full"
                onClick={() => {
                  setMoreOpen(false);
                  onSetCustomRange(true);
                }}
              >
                Custom date range
              </button>
            )}
            <Link href="/nwrb" className="btn w-full" onClick={() => setMoreOpen(false)}>
              NWRB Quarterly Report ↗
            </Link>
            {isCockpitPage ? (
              <Link href="/activities" className="btn w-full" onClick={() => setMoreOpen(false)}>
                ← Activities Monitor
              </Link>
            ) : (
              <Link href="/pavia-plant" className="btn w-full" onClick={() => setMoreOpen(false)}>
                Open Full Cockpit ↗
              </Link>
            )}
          </div>
        </div>
      </SlideOver>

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
            <DatePickerButton
              value={fromDate}
              today={today}
              ariaLabel="From date"
              showYear
              onChange={onSetFromDate}
            />
            <span className="text-secondary-xs">to</span>
            <DatePickerButton
              value={toDate}
              today={today}
              ariaLabel="To date"
              showYear
              onChange={onSetToDate}
            />
          </div>
        ) : (
          <button type="button" className="btn btn-sm desktop-only" onClick={() => onSetCustomRange(true)}>
            Custom range ({formatShortDateRange(fromDate, toDate)})
          </button>
        )}
      </div>
    </div>
  );
}
