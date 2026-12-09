import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
} from '@/components/ui';

export default function NwrbLoading() {
  return (
    <PageSkeletonShell label="Loading NWRB quarterly extraction" maxWidth={1320}>
      <PageHeaderSkeleton
        titleWidth="min(270px, 75%)"
        subtitleWidth="min(360px, 92%)"
        actionWidths={[132, 116]}
      />

      {/* KPI cards */}
      <div className="skeleton-stat-grid">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card card-pad-sm stack-xs">
            <Skeleton width="62%" height={13} />
            <Skeleton width="46%" height={24} />
            <Skeleton width="78%" height={12} />
          </div>
        ))}
      </div>

      {/* Period / permittee filter toolbar */}
      <div className="card card-pad-sm" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Skeleton width={110} height={34} />
        <Skeleton width={150} height={34} />
        <Skeleton width={180} height={34} style={{ flex: '1 1 160px' }} />
      </div>

      {/* Quarterly extraction table */}
      <div className="card card-pad stack-xs">
        <Skeleton width="min(240px, 70%)" height={18} />
        <Skeleton width="100%" height={34} />
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} width="100%" height={36} />
        ))}
      </div>
    </PageSkeletonShell>
  );
}
