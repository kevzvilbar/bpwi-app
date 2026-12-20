import type { ReactNode } from 'react';
import { formatShortDayDate } from '@/lib/date';
import { formatNumber as fmtNum } from '@/lib/number-format';
import { resolvePaviaMeterLabel, type PaviaPlantConfigRow, type PaviaPlantSummary } from '@/lib/pavia-plant-ops';
import { PAVIA_METER_REMARK_STATUS_LABELS, type PaviaMeterRemarkRow } from '@/lib/pavia-meter-remarks';
import { Sparkline, StatCard } from '@/components/ui';

interface Props {
  totals: PaviaPlantSummary['totals'];
  plantConfig?: Partial<PaviaPlantConfigRow> | null;
  distSeries: Parameters<typeof Sparkline>[0]['points'];
  intakeSeries: Parameters<typeof Sparkline>[0]['points'];
  /** Meters with an open Stuck or Damaged remark: what they total is not a real reading. */
  brokenMeters?: ReadonlyMap<string, PaviaMeterRemarkRow>;
}

function brokenNote(issue: PaviaMeterRemarkRow): string {
  return `Meter ${PAVIA_METER_REMARK_STATUS_LABELS[issue.status].toLowerCase()} since ${formatShortDayDate(issue.remark_date)}`;
}

/** A meter that gave no reading is "No reading", never "0.0 m³". */
function readingValue(value: number, broken: boolean): ReactNode {
  return broken && value <= 0 ? <span className="stat-value-empty">No reading</span> : `${fmtNum(value, 1)} m³`;
}

/** The Distribution and Intake tiles, which show the open meter remark instead of a false zero. */
export default function PaviaIntakeDistributionKpis({ totals, plantConfig, distSeries, intakeSeries, brokenMeters }: Props) {
  const distIssue = brokenMeters?.get('distribution_m3');
  const intakeIssue = brokenMeters?.get('intake_raw_m3');
  return (
    <>
      <StatCard
        label="Distribution Volume"
        value={readingValue(totals.distributionM3, Boolean(distIssue))}
        subtitleTone={distIssue ? 'warn' : 'default'}
        subtitle={
          <>
            {distIssue && (
              <>
                <strong>{brokenNote(distIssue)}</strong>
                <br />
              </>
            )}
            {totals.belcyCommercialDaysCount > 0 || totals.belcyCommercialM3 > 0 ? (
              <>
                {resolvePaviaMeterLabel(plantConfig, 'belcy_commercial_m3', { short: true })}:{' '}
                <strong>{fmtNum(totals.belcyCommercialM3, 1)} m³</strong> ·{' '}
              </>
            ) : null}
            Free Water: <strong>{fmtNum(totals.freeWaterM3, 1)} m³</strong> · Total Delivered:{' '}
            <strong>{fmtNum(totals.totalDeliveredM3, 1)} m³</strong>
          </>
        }
        sparkline={<Sparkline points={distSeries} label="Distribution meter trend" unit="m³" tone="accent" />}
      />
      <StatCard
        label="Intake Raw & Recovery"
        value={readingValue(totals.intakeRawM3, Boolean(intakeIssue))}
        subtitle={
          intakeIssue
            ? `${brokenNote(intakeIssue)} · recovery not available`
            : totals.recoveryPct !== null
              ? `${totals.recoveryPct.toFixed(1)}% Total Recovery (${totals.distributionRecoveryPct?.toFixed(1) ?? '—'}% Dist)`
              : 'Need consecutive readings for delta'
        }
        subtitleTone={intakeIssue || (totals.recoveryPct !== null && totals.recoveryPct < 75) ? 'warn' : 'ok'}
        sparkline={<Sparkline points={intakeSeries} label="Intake raw water trend" unit="m³" tone="ok" />}
      />
    </>
  );
}
