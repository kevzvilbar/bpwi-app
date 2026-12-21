import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  StatStripSkeleton,
} from '@/components/ui';

export default function PressureLoading() {
  return (
    <PageSkeletonShell label="Loading pressure monitor" maxWidth={1100}>
      <PageHeaderSkeleton
        titleWidth="min(220px, 66%)"
        subtitleWidth="min(320px, 88%)"
        actionWidths={[44, 128]}
      />

      <StatStripSkeleton count={3} />

      <div className="card card-pad stack-sm">
        <Skeleton width="min(200px, 60%)" height={16} />
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} width="100%" height={46} />
        ))}
      </div>
    </PageSkeletonShell>
  );
}
