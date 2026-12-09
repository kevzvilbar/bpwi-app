import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  StatStripSkeleton,
} from '@/components/ui';

export default function PaviaPlantLoading() {
  return (
    <PageSkeletonShell label="Loading Pavia Plant operations" maxWidth={1440}>
      <PageHeaderSkeleton
        titleWidth="min(250px, 70%)"
        subtitleWidth="min(340px, 90%)"
        actionWidths={[136]}
      />

      <StatStripSkeleton count={4} />

      <div className="skeleton-stat-grid">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card card-pad-sm stack-xs">
            <Skeleton width="62%" height={13} />
            <Skeleton width="48%" height={24} />
            <Skeleton width="76%" height={12} />
          </div>
        ))}
      </div>

      <div className="card card-pad stack-sm">
        <Skeleton width="min(240px, 72%)" height={18} />
        <Skeleton width="100%" height={180} />
      </div>
    </PageSkeletonShell>
  );
}
