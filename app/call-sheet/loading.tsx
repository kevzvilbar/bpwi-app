import { PageHeaderSkeleton, PageSkeletonShell, Skeleton } from '@/components/ui';

export default function CallSheetLoading() {
  return (
    <PageSkeletonShell label="Loading standby call sheet" maxWidth={1320}>
      <PageHeaderSkeleton
        titleWidth="min(210px, 65%)"
        subtitleWidth="min(300px, 85%)"
        actionWidths={[132]}
      />

      <div className="call-sheet-split">
        <div className="card card-pad stack-sm">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} height={68} />
          ))}
        </div>
        <div className="card card-pad stack-xs">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} height={36} />
          ))}
        </div>
      </div>
    </PageSkeletonShell>
  );
}
