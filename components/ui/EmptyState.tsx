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
        <strong className="empty-state-title">{title}</strong>
        {description && <div className="empty-state-desc">{description}</div>}
        {action && <div className="empty-state-action">{action}</div>}
      </div>
    </div>
  );
}
