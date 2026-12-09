import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  TabsSkeleton,
} from '@/components/ui';

export default function ReportsLoading() {
  return (
    <PageSkeletonShell label="Loading accomplishment reports" maxWidth={1120}>
      <PageHeaderSkeleton
        titleWidth="min(240px, 70%)"
        subtitleWidth="min(320px, 88%)"
        actionWidths={[96, 112]}
      />

      <TabsSkeleton widths={[108, 122, 116]} />

      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="card card-pad stack-sm">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Skeleton width="min(260px, 72%)" height={20} />
            <Skeleton width={82} height={22} radius={999} />
          </div>
          <Skeleton width="100%" height={80} />
        </div>
      ))}
    </PageSkeletonShell>
  );
}
