import { PageHeaderSkeleton, PageSkeletonShell, Skeleton } from '@/components/ui';

export default function OrgChartLoading() {
  return (
    <PageSkeletonShell label="Loading organization chart" maxWidth={1280}>
      <PageHeaderSkeleton
        titleWidth="min(220px, 68%)"
        subtitleWidth="min(310px, 85%)"
        actionWidths={[92, 92]}
      />

      <div className="skeleton-card-grid">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card card-pad stack-xs">
            <Skeleton width="min(160px, 70%)" height={18} />
            <Skeleton width="100%" height={64} />
          </div>
        ))}
      </div>
    </PageSkeletonShell>
  );
}
