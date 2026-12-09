import { PRINT_HAIRLINE, PRINT_INK, PRINT_MUTED, PRINT_NAVY, PRINT_TABLE_STYLE, PRINT_TD_STYLE, PRINT_TH_STYLE, PrintSectionHeader } from '@/components/ReportSheetPrimitives';
import { formatHz, type PumpFreqTimeline } from '@/lib/pump-freq-timeline';

const W = 640;
const H = 210;
const PAD = { l: 44, r: 16, t: 14, b: 34 };
const MAX_LOG_ROWS = 12;
const MUTED_STYLE = { color: PRINT_MUTED, fontSize: 10.5, margin: '4px 0' } as const;
const TABLE_STYLE = { ...PRINT_TABLE_STYLE, fontSize: 11 } as const;
const TH_WHEN_STYLE = { ...PRINT_TH_STYLE, width: '30%' } as const;
const TH_CHANGE_STYLE = { ...PRINT_TH_STYLE, width: '24%' } as const;
const TD_STRONG_STYLE = { ...PRINT_TD_STYLE, fontWeight: 600 } as const;
const TD_NOTE_STYLE = { ...PRINT_TD_STYLE, borderBottom: PRINT_HAIRLINE } as const;
const LEGEND_ITEM_STYLE = { marginRight: 14, whiteSpace: 'nowrap' } as const;

/** Colour plus dash and marker shape so the three pumps stay distinguishable on a black-and-white print. */
const SERIES_STYLES = [
  { color: PRINT_NAVY, dash: undefined, marker: 'circle' },
  { color: '#0f7c8f', dash: '6 3', marker: 'square' },
  { color: '#b45309', dash: '2 3', marker: 'diamond' },
] as const;

const tickFmt = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
});
const fmt = (t: number) => tickFmt.format(new Date(t));

function Marker({ kind, x, y, color, r }: { kind: string; x: number; y: number; color: string; r: number }) {
  if (kind === 'square') return <rect x={x - r} y={y - r} width={r * 2} height={r * 2} fill={color} />;
  if (kind === 'diamond') {
    return <polygon points={`${x},${y - r - 1} ${x + r + 1},${y} ${x},${y + r + 1} ${x - r - 1},${y}`} fill={color} />;
  }
  return <circle cx={x} cy={y} r={r} fill={color} />;
}

export default function PumpFrequencyTimeline({
  timeline,
  currentActivityId,
  windowLabel,
}: {
  timeline: PumpFreqTimeline;
  currentActivityId: string;
  windowLabel: string;
}) {
  const { series, changes, range } = timeline;
  if (!range) return null;

  const hzAll = series.flatMap((s) => s.points.map((p) => p.hz));
  // Round the span up to a multiple of 4 so the five gridlines land on whole, evenly spaced Hz values.
  const yMin = Math.max(0, Math.floor(Math.min(...hzAll) - 2));
  const ySpan = Math.max(4, Math.ceil((Math.ceil(Math.max(...hzAll) + 2) - yMin) / 4) * 4);

  // A single reading has no width; give it room so the dot sits mid-chart.
  const pad = range.end === range.start ? 30 * 60_000 : 0;
  const x0 = range.start - pad;
  const x1 = range.end + pad;
  const xSpan = x1 - x0;
  const px = (t: number) => PAD.l + ((t - x0) / xSpan) * (W - PAD.l - PAD.r);
  const py = (hz: number) => PAD.t + (1 - (hz - yMin) / ySpan) * (H - PAD.t - PAD.b);

  const yTicks = Array.from({ length: 5 }, (_, i) => yMin + (ySpan * i) / 4);
  const xTicks = Array.from({ length: 4 }, (_, i) => x0 + (xSpan * i) / 3);

  const shownChanges = changes.slice(-MAX_LOG_ROWS);
  const hidden = changes.length - shownChanges.length;

  return (
    <div>
      <PrintSectionHeader title="Pump Frequency Timeline" />
      <div style={MUTED_STYLE}>
        {windowLabel}. Each line holds the last recorded set frequency until the next reading.
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={`Set frequency over time for ${series.map((s) => s.label).join(', ')}`}
      >
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={py(v)} y2={py(v)} stroke="#d6d6d0" strokeWidth={0.6} />
            <text x={PAD.l - 6} y={py(v) + 3} fontSize={9} textAnchor="end" fill={PRINT_MUTED}>
              {v}
            </text>
          </g>
        ))}
        <text x={10} y={PAD.t + 4} fontSize={9} fill={PRINT_MUTED}>
          Hz
        </text>
        {xTicks.map((t, i) => (
          <text
            key={`x${i}`}
            x={px(t)}
            y={H - 12}
            fontSize={9}
            textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
            fill={PRINT_MUTED}
          >
            {fmt(t)}
          </text>
        ))}
        {series.map((s, i) => {
          const st = SERIES_STYLES[i % SERIES_STYLES.length]!;
          if (s.points.length === 0) return null;
          let d = '';
          s.points.forEach((p, idx) => {
            d += idx === 0 ? `M${px(p.t)},${py(p.hz)}` : ` H${px(p.t)} V${py(p.hz)}`;
          });
          d += ` H${px(Math.max(range.end, s.points[s.points.length - 1]!.t))}`;
          return (
            <g key={s.key}>
              <path d={d} fill="none" stroke={st.color} strokeWidth={1.8} strokeDasharray={st.dash} />
              {s.points.map((p) => (
                <g key={`${s.key}-${p.t}`}>
                  {p.activityId === currentActivityId && (
                    <circle cx={px(p.t)} cy={py(p.hz)} r={7} fill="none" stroke={PRINT_INK} strokeWidth={1} />
                  )}
                  <Marker kind={st.marker} x={px(p.t)} y={py(p.hz)} color={st.color} r={3} />
                </g>
              ))}
            </g>
          );
        })}
      </svg>
      <div style={MUTED_STYLE}>
        {series.map((s, i) => {
          const st = SERIES_STYLES[i % SERIES_STYLES.length]!;
          return (
            <span key={s.key} style={LEGEND_ITEM_STYLE}>
              <svg width={22} height={10} aria-hidden="true">
                <line x1={0} x2={22} y1={5} y2={5} stroke={st.color} strokeWidth={2} strokeDasharray={st.dash} />
              </svg>{' '}
              {s.label}
            </span>
          );
        })}
        <span style={LEGEND_ITEM_STYLE}>
          <svg width={14} height={14} aria-hidden="true">
            <circle cx={7} cy={7} r={5.5} fill="none" stroke={PRINT_INK} strokeWidth={1} />
          </svg>{' '}
          This report&apos;s reading
        </span>
      </div>

      {shownChanges.length > 0 ? (
        <table style={TABLE_STYLE}>
          <thead>
            <tr>
              <th style={TH_WHEN_STYLE}>When (Manila)</th>
              <th style={PRINT_TH_STYLE}>Pump</th>
              <th style={TH_CHANGE_STYLE}>Change</th>
            </tr>
          </thead>
          <tbody>
            {hidden > 0 && (
              <tr>
                <td style={TD_NOTE_STYLE} colSpan={3}>
                  {hidden} earlier change{hidden === 1 ? '' : 's'} not shown
                </td>
              </tr>
            )}
            {shownChanges.map((c) => (
              <tr key={`${c.key}-${c.t}`}>
                <td style={PRINT_TD_STYLE}>{fmt(c.t)}</td>
                <td style={PRINT_TD_STYLE}>{c.label}</td>
                <td style={TD_STRONG_STYLE}>
                  {c.from === null ? '' : `${formatHz(c.from)} → `}
                  {formatHz(c.to)} Hz
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div style={MUTED_STYLE}>
          No frequency changes recorded in this period.
        </div>
      )}
    </div>
  );
}
