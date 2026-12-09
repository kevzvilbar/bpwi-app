import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  TabsSkeleton,
} from '@/components/ui';

export default function ActivitiesLoading() {
  return (
    <PageSkeletonShell label="Loading daily activities" maxWidth={1440}>
      <PageHeaderSkeleton
        titleWidth="min(230px, 68%)"
        subtitleWidth="min(320px, 90%)"
        actionWidths={[136, 112]}
      />

      <TabsSkeleton widths={[108, 116, 102, 114, 112]} />

      {/* Duty Matrix Skeleton */}
      <div className="card card-pad stack-sm">
        <Skeleton width="min(240px, 75%)" height={18} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))', gap: 8 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} height={72} />
          ))}
        </div>
      </div>

      {/* Activity Cards Skeleton */}
      <div className="skeleton-card-grid">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card card-pad stack-xs">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <Skeleton width={124} height={22} radius={999} />
              <Skeleton width={68} height={20} radius={999} />
            </div>
            <Skeleton width="76%" height={17} />
            <Skeleton width="100%" height={44} />
          </div>
        ))}
      </div>
    </PageSkeletonShell>
  );
}
