import type { ReactNode } from 'react';

export interface PageHeaderProps {
  title: ReactNode;
  /** Heading element for the title. Use 'h2' when the page already renders its own h1. */
  titleAs?: 'h1' | 'h2';
  subtitle?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/** Standard workspace page header placing title/metadata left and primary actions top-right. */
export function PageHeader({
  title,
  titleAs: TitleTag = 'h1',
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
          <TitleTag className="page-title">{title}</TitleTag>
          {badges && <div className="row-wrap">{badges}</div>}
        </div>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="ui-page-header-actions">{actions}</div>}
    </header>
  );
}
