import type { ReactNode } from 'react';

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/** Standard workspace page header placing title/metadata left and primary actions top-right. */
export function PageHeader({
  title,
  subtitle,
  badges,
  actions,
  className = '',
}: PageHeaderProps) {
  const classes = ['ui-page-header', className].filter(Boolean).join(' ');
  return (
    <header className={classes}>
      <div className="ui-page-header-main">
        <div className="ui-page-header-title-row">
          <h1 className="page-title">{title}</h1>
          {badges && <div className="row-wrap">{badges}</div>}
        </div>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="ui-page-header-actions">{actions}</div>}
    </header>
  );
}
