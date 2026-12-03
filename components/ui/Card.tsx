import type { ReactNode } from 'react';

export interface CardProps {
  padded?: boolean;
  header?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** Elevated surface container with optional header and footer bands. */
export function Card({
  padded = true,
  header,
  footer,
  className = '',
  children,
}: CardProps) {
  const classes = [
    'card',
    'ui-card',
    padded && !header && !footer ? 'card-pad' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  if (!header && !footer) {
    return <div className={classes}>{children}</div>;
  }

  return (
    <div className={classes}>
      {header && <div className="ui-card-header">{header}</div>}
      <div className={padded ? 'ui-card-body' : undefined}>{children}</div>
      {footer && <div className="ui-card-footer">{footer}</div>}
    </div>
  );
}
