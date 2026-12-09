import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  TabsSkeleton,
} from '@/components/ui';

export default function OperatorsLoading() {
  return (
    <PageSkeletonShell label="Loading operators and setup" maxWidth={1280}>
      <PageHeaderSkeleton
        titleWidth="min(240px, 70%)"
        subtitleWidth="min(360px, 90%)"
        actionWidths={[132]}
      />

      <TabsSkeleton widths={[108, 102, 114, 96, 94, 118]} />

      <div className="card card-pad-sm" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Skeleton width="min(260px, 100%)" height={34} style={{ flex: '1 1 180px' }} />
        <Skeleton width={72} height={28} radius={999} />
        <Skeleton width={78} height={28} radius={999} />
      </div>

      <div className="card card-pad stack-xs">
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} height={38} />
        ))}
      </div>
    </PageSkeletonShell>
  );
}
