import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  StatStripSkeleton,
} from '@/components/ui';

export default function AnalyticsLoading() {
  return (
    <PageSkeletonShell label="Loading analytics" maxWidth={1440}>
      <PageHeaderSkeleton
        titleWidth="min(180px, 55%)"
        subtitleWidth="min(340px, 85%)"
        actionWidths={[160, 130]}
      />
      <StatStripSkeleton count={4} />
      <div className="card card-pad stack-sm">
        <Skeleton width="min(220px, 65%)" height={18} />
        <Skeleton width="100%" height={220} />
      </div>
    </PageSkeletonShell>
  );
}
