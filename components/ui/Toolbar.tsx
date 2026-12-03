import type { ReactNode } from 'react';

export interface ToolbarProps {
  sticky?: boolean;
  className?: string;
  children: ReactNode;
}

/** Compact flex command/filter bar used above data tables, rosters, and feeds. */
export function Toolbar({
  sticky = false,
  className = '',
  children,
}: ToolbarProps) {
  const classes = [
    'card',
    'no-print',
    'ui-toolbar',
    sticky ? 'is-sticky' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return <div className={classes}>{children}</div>;
}
