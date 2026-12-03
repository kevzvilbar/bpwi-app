import type { ReactNode } from 'react';

export interface DataTableProps {
  maxHeight?: string;
  stickyHeader?: boolean;
  className?: string;
  tableClassName?: string;
  children: ReactNode;
}

/** Scroll-safe desktop data table shell with optional sticky column headers. */
export function DataTable({
  maxHeight,
  stickyHeader = true,
  className = '',
  tableClassName = '',
  children,
}: DataTableProps) {
  const wrapClasses = ['card', 'responsive-table-wrap', 'ui-datatable-wrap', className]
    .filter(Boolean)
    .join(' ');
  const tblClasses = ['data-table', stickyHeader ? 'data-table-sticky' : '', tableClassName]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={wrapClasses} style={maxHeight ? { maxHeight } : undefined}>
      <table className={tblClasses}>{children}</table>
    </div>
  );
}
