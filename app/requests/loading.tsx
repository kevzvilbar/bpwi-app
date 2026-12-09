import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  TabsSkeleton,
} from '@/components/ui';

export default function RequestsLoading() {
  return (
    <PageSkeletonShell label="Loading change requests" maxWidth={1120}>
      <PageHeaderSkeleton
        titleWidth="min(210px, 65%)"
        subtitleWidth="min(300px, 85%)"
        actionWidths={[120]}
      />

      <TabsSkeleton widths={[92, 98, 96, 90]} />

      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="card card-pad stack-sm">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Skeleton width="min(240px, 70%)" height={20} />
            <Skeleton width={76} height={22} radius={999} />
          </div>
          <Skeleton width="100%" height={68} />
        </div>
      ))}
    </PageSkeletonShell>
  );
}
