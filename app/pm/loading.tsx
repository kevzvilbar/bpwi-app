import { PageHeaderSkeleton, PageSkeletonShell, Skeleton } from '@/components/ui';

export default function PmLoading() {
  return (
    <PageSkeletonShell label="Loading PM planner" maxWidth={1440}>
      <PageHeaderSkeleton
        titleWidth="min(210px, 65%)"
        subtitleWidth="min(300px, 85%)"
        actionWidths={[116, 128]}
      />

      {/* Category filter chip strip */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} width={88 + (i % 3) * 18} height={28} radius={999} />
        ))}
      </div>

      <div className="pm-layout">
        <div className="card card-pad-sm" style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
          {Array.from({ length: 28 }).map((_, i) => (
            <Skeleton key={i} height={72} />
          ))}
        </div>
        <div className="card card-pad-sm stack-sm">
          <Skeleton width="min(160px, 70%)" height={20} />
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} height={58} />
          ))}
        </div>
      </div>
    </PageSkeletonShell>
  );
}
