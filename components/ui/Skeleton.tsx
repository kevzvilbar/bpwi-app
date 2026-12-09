import type { CSSProperties, ReactNode } from 'react';

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
  style?: CSSProperties;
}

/** Single shimmer placeholder block. Always hidden from assistive tech (parent announces loading status). */
export function Skeleton({
  width = '100%',
  height = 16,
  radius,
  className = '',
  style,
}: SkeletonProps) {
  const classes = ['skeleton', className].filter(Boolean).join(' ');
  return (
    <div
      aria-hidden="true"
      className={classes}
      style={{
        width,
        height,
        ...(radius !== undefined ? { borderRadius: radius } : {}),
        ...style,
      }}
    />
  );
}

export interface PageSkeletonShellProps {
  label: string;
  maxWidth?: number | string;
  className?: string;
  children: ReactNode;
}

/** Accessible page-level loading wrapper matching standard workspace padding and max-width. */
export function PageSkeletonShell({
  label,
  maxWidth = 1280,
  className = '',
  children,
}: PageSkeletonShellProps) {
  const classes = ['skeleton-page', className].filter(Boolean).join(' ');
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label={label}
      className={classes}
      style={{ maxWidth }}
    >
      <span className="sr-only">{label}…</span>
      {children}
    </div>
  );
}

export interface PageHeaderSkeletonProps {
  titleWidth?: number | string;
  subtitleWidth?: number | string;
  showSubtitle?: boolean;
  actionWidths?: Array<number | string>;
}

/** Mirrors `<PageHeader />` without adding an extra card box or overflowing mobile widths. */
export function PageHeaderSkeleton({
  titleWidth = 'min(240px, 72%)',
  subtitleWidth = 'min(340px, 90%)',
  showSubtitle = true,
  actionWidths = [128],
}: PageHeaderSkeletonProps) {
  return (
    <div className="skeleton-header">
      <div className="skeleton-header-main">
        <Skeleton width={titleWidth} height={26} />
        {showSubtitle && <Skeleton width={subtitleWidth} height={14} />}
      </div>
      {actionWidths.length > 0 && (
        <div className="skeleton-header-actions">
          {actionWidths.map((w, i) => (
            <Skeleton key={i} width={w} height={34} />
          ))}
        </div>
      )}
    </div>
  );
}

export interface TabsSkeletonProps {
  widths?: Array<number | string>;
}

/** Mirrors `<SegmentedTabs />` in a compact muted rail. */
export function TabsSkeleton({ widths = [110, 126, 118] }: TabsSkeletonProps) {
  return (
    <div className="skeleton-tabs" aria-hidden="true">
      {widths.map((w, i) => (
        <Skeleton key={i} width={w} height={30} radius={7} />
      ))}
    </div>
  );
}

export interface StatStripSkeletonProps {
  count?: number;
}

/** Mirrors `<StatStrip />` bordered multi-metric bar. */
export function StatStripSkeleton({ count = 4 }: StatStripSkeletonProps) {
  return (
    <div className="stat-strip" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="stat-strip-item">
          <Skeleton width="58%" height={11} />
          <Skeleton width="44%" height={20} style={{ marginTop: 4 }} />
        </div>
      ))}
    </div>
  );
}

/** Shared Field / Mobile workspace skeleton used by `/field`, `/mobile`, and `FieldOfflineShell`. */
export function FieldWorkspaceSkeleton({ label = 'Loading field workspace' }: { label?: string }) {
  return (
    <div
      className="tasks-shell stack-md"
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label={label}
    >
      <span className="sr-only">{label}…</span>
      <div className="card card-pad-sm" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <Skeleton width="min(260px, 100%)" height={38} radius={10} />
        <div style={{ display: 'flex', gap: 8, flex: '1 1 200px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Skeleton width="min(180px, 100%)" height={36} style={{ flex: '1 1 140px' }} />
          <Skeleton width={116} height={36} />
        </div>
      </div>

      <div className="kanban-board desktop-only-kanban">
        {Array.from({ length: 3 }).map((_, col) => (
          <div key={col} className="kanban-col">
            <Skeleton width={132} height={18} />
            {Array.from({ length: 3 }).map((_, row) => (
              <div key={row} className="card card-pad-sm stack-xs">
                <Skeleton width={104} height={20} radius={999} />
                <Skeleton width="82%" height={15} />
                <Skeleton width="100%" height={34} />
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="mobile-only-block">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card card-pad-sm stack-xs">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <Skeleton width={104} height={20} radius={999} />
              <Skeleton width={64} height={18} radius={999} />
            </div>
            <Skeleton width="80%" height={15} />
            <Skeleton width="100%" height={34} />
          </div>
        ))}
      </div>
    </div>
  );
}
