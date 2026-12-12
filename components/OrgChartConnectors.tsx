import type { CSSProperties } from 'react';
import type { OrgColorTheme } from '@/lib/org-chart';
import type { OrgChartMeta } from '@/components/OrgChartModals';

export const DEFAULT_META: OrgChartMeta = {
  title: 'BP Waterworks Inc. — Iloilo Field Office',
  subtitle: 'Master Organizational Chart & Shift Schedule',
  legend1: 'Regular Duty: 7:00 AM – 4:00 PM',
  legend2: 'Night Shift: 10:00 PM – 7:00 AM',
};

export const THEME_STYLES: Record<OrgColorTheme, { bg: string; fg: string; border: string; badgeBg: string; badgeFg: string }> = {
  navy: { bg: '#0b2a45', fg: '#ffffff', border: '#0b2a45', badgeBg: '#163d5e', badgeFg: '#e2e8f0' },
  blue: { bg: '#0369a1', fg: '#ffffff', border: '#075985', badgeBg: 'var(--info-bg)', badgeFg: 'var(--info-fg)' },
  teal: { bg: '#0f766e', fg: '#ffffff', border: '#115e59', badgeBg: 'var(--ok-bg)', badgeFg: 'var(--ok-fg)' },
  purple: { bg: '#5b21b6', fg: '#ffffff', border: '#4c1d95', badgeBg: 'var(--violet-bg)', badgeFg: 'var(--violet-fg)' },
  amber: { bg: 'var(--warn-bg)', fg: 'var(--warn-fg)', border: 'var(--warn-border)', badgeBg: 'var(--warn-bg)', badgeFg: 'var(--warn-fg)' },
  slate: { bg: 'var(--surface)', fg: 'var(--text)', border: 'var(--border)', badgeBg: 'var(--info-bg)', badgeFg: 'var(--info-fg)' },
};

export const ORG_S = {
  execGrid: { display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 0 },
  execCenter: { display: 'flex', flexDirection: 'column', alignItems: 'center' },
  supportBox: { border: '1px dashed var(--border-strong)', borderRadius: 10, background: 'var(--surface)' },
  teamBox: { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10 },
  emptyTeamBox: { background: 'var(--surface)', border: '1px dashed var(--border)', borderRadius: 10 },
  orphanBox: { border: '1px dashed var(--border-strong)', borderRadius: 10, background: 'var(--surface-muted)', marginTop: 14 },
} satisfies Record<string, CSSProperties>;

/**
 * Colour that runs from a department head through its connector dot to its team box.
 * `bg` is the fill (dots, top rule); `ink` is a darker shade for text on a light surface.
 */
export function lineageOf(theme: OrgColorTheme): { bg: string; ink: string } {
  if (theme === 'navy' || theme === 'blue' || theme === 'teal' || theme === 'purple') {
    return { bg: THEME_STYLES[theme].bg, ink: THEME_STYLES[theme].border };
  }
  if (theme === 'amber') return { bg: 'var(--warn-fg)', ink: 'var(--warn-fg)' };
  return { bg: 'var(--accent)', ink: 'var(--accent)' };
}

export function StemDown({ height = 14 }: { height?: number }) {
  return <div className="org-stem" style={{ height }} aria-hidden="true" />;
}

/** Bus with rounded elbows; each drop ends in a dot that can carry its department colour. */
export function BusConnector({
  items,
  gridTemplateColumns,
  height,
  dotColors,
}: {
  items: Array<{ key: string; span?: number }>;
  gridTemplateColumns: string;
  height: number;
  dotColors?: Array<string | undefined>;
}) {
  const last = items.length - 1;
  return (
    <div className="org-bus" style={{ gridTemplateColumns }} aria-hidden="true">
      {items.map((item, idx) => {
        const kind = items.length === 1 ? 'solo' : idx === 0 ? 'first' : idx === last ? 'last' : 'mid';
        const cellStyle = {
          gridColumn: item.span ? `span ${item.span}` : undefined,
          height,
          '--org-bus-h': `${height}px`,
          '--org-dot': dotColors?.[idx],
        } as CSSProperties;
        return (
          <div key={item.key} className="org-bus__cell" style={cellStyle}>
            <span className={`org-bus__line org-bus__line--${kind}`} />
            <span className="org-bus__dot" />
          </div>
        );
      })}
    </div>
  );
}
