import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  TabsSkeleton,
} from '@/components/ui';

export default function SitesLoading() {
  return (
    <PageSkeletonShell label="Loading sites and wells directory" maxWidth={1280}>
      <PageHeaderSkeleton
        titleWidth="min(210px, 65%)"
        subtitleWidth="min(380px, 92%)"
        actionWidths={[136]}
      />

      <TabsSkeleton widths={[106, 138, 152]} />

      {/* Filter toolbar */}
      <div className="card card-pad-sm" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Skeleton width={70} height={30} radius={7} />
          <Skeleton width={92} height={30} radius={7} />
          <Skeleton width={76} height={30} radius={7} />
          <Skeleton width={104} height={30} radius={7} />
        </div>
        <Skeleton width="min(260px, 100%)" height={34} style={{ marginLeft: 'auto', flex: '1 1 180px' }} />
      </div>

      {/* Site cards grid */}
      <div className="site-grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card card-pad stack-xs" style={{ minHeight: 132 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Skeleton width="55%" height={18} />
              <Skeleton width={68} height={20} radius={999} />
            </div>
            <Skeleton width="78%" height={13} />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
              <Skeleton width={74} height={20} radius={999} />
              <Skeleton width={82} height={20} radius={999} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 'auto', paddingTop: 6 }}>
              <Skeleton width="48%" height={12} />
              <Skeleton width={64} height={12} />
            </div>
          </div>
        ))}
      </div>
    </PageSkeletonShell>
  );
}
