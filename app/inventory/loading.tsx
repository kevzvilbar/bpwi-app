import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  StatStripSkeleton,
  TabsSkeleton,
} from '@/components/ui';

export default function InventoryLoading() {
  return (
    <PageSkeletonShell label="Loading consumables inventory" maxWidth={1280}>
      <PageHeaderSkeleton
        titleWidth="min(240px, 68%)"
        subtitleWidth="min(340px, 90%)"
        actionWidths={[124, 108]}
      />

      <StatStripSkeleton count={4} />

      <TabsSkeleton widths={[104, 96, 118, 92]} />

      <div className="card card-pad-sm" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Skeleton width="min(260px, 100%)" height={34} style={{ flex: '1 1 180px' }} />
        <Skeleton width={110} height={32} radius={999} />
        <Skeleton width={110} height={32} radius={999} />
      </div>

      <div className="skeleton-card-grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card card-pad stack-sm">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Skeleton width="58%" height={18} />
              <Skeleton width={68} height={20} radius={999} />
            </div>
            <Skeleton width="100%" height={28} />
            <Skeleton width="100%" height={28} />
            <Skeleton width="72%" height={14} />
          </div>
        ))}
      </div>
    </PageSkeletonShell>
  );
}
