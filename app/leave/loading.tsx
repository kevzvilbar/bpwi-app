import { PageHeaderSkeleton, PageSkeletonShell, Skeleton } from '@/components/ui';

export default function LeaveLoading() {
  return (
    <PageSkeletonShell label="Loading leave records" maxWidth={1200}>
      <PageHeaderSkeleton
        titleWidth="min(200px, 65%)"
        subtitleWidth="min(300px, 85%)"
        actionWidths={[136]}
      />

      <div className="card card-pad stack-xs">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} height={36} />
        ))}
      </div>
    </PageSkeletonShell>
  );
}
