import type { ReactNode } from 'react';

export interface StatStripItem {
  label: string;
  value: ReactNode;
  /** Small secondary text next to the value, e.g. "9 low · 4 out". */
  detail?: ReactNode;
  tone?: 'default' | 'warn' | 'ok' | 'danger';
  /** Native tooltip explaining exactly what is being counted. */
  title?: string;
}

export interface StatStripProps {
  items: StatStripItem[];
  ariaLabel: string;
  className?: string;
}

/**
 * A compact alternative to a row of full StatCards: one bordered strip, roughly one third of the height.
 * Items wrap into two columns on phones and sit in a single row on wider screens.
 */
export function StatStrip({ items, ariaLabel, className = '' }: StatStripProps) {
  const classes = ['stat-strip', className].filter(Boolean).join(' ');
  return (
    <div className={classes} role="group" aria-label={ariaLabel}>
      {items.map((it) => (
        <div key={it.label} className="stat-strip-item" title={it.title}>
          <span className="stat-strip-label">{it.label}</span>
          <span className="stat-strip-main">
            <strong className={`stat-strip-value tabular-nums${it.tone && it.tone !== 'default' ? ` stat-strip-${it.tone}` : ''}`}>
              {it.value}
            </strong>
            {it.detail !== undefined && it.detail !== null && <span className="stat-strip-detail">{it.detail}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
