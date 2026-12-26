import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  minHeight?: number;
  className?: string;
  /** One quiet line with no dashed box; use when the page already offers the primary action nearby. */
  compact?: boolean;
}

export function EmptyState({
  title,
  description,
  action,
  minHeight,
  className = '',
  compact = false,
}: EmptyStateProps) {
  if (compact) {
    return (
      <div className={['empty-state-line', className].filter(Boolean).join(' ')} role="status">
        <span>{title}</span>
        {description && <span className="empty-state-line-desc">{description}</span>}
        {action}
      </div>
    );
  }
  const classes = ['empty-state', className].filter(Boolean).join(' ');

  return (
    <div className={classes} style={minHeight ? { minHeight } : undefined}>
      <div className="empty-state-inner">
        <svg className="u-color-var-text-muted" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 13h5l1.5 3h5L16 13h5M5 5h14l2 8v6H3v-6l2-8Z" />
        </svg>
        <strong className="empty-state-title">{title}</strong>
        {description && <div className="empty-state-desc">{description}</div>}
        {action && <div className="empty-state-action">{action}</div>}
      </div>
    </div>
  );
}
