import { PageHeaderSkeleton, PageSkeletonShell, Skeleton } from '@/components/ui';

export default function GenerateLoading() {
  return (
    <PageSkeletonShell label="Loading schedule generator" maxWidth={960}>
      <PageHeaderSkeleton
        titleWidth="min(220px, 68%)"
        subtitleWidth="min(320px, 88%)"
        actionWidths={[]}
      />

      <div className="card card-pad stack-sm">
        <Skeleton width="min(220px, 70%)" height={22} />
        <Skeleton width="100%" height={42} />
        <Skeleton width="100%" height={180} />
      </div>
    </PageSkeletonShell>
  );
}
