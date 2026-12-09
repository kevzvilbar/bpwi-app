import {
  PageHeaderSkeleton,
  PageSkeletonShell,
  Skeleton,
  StatStripSkeleton,
  TabsSkeleton,
} from '@/components/ui';

export default function SiteDetailLoading() {
  return (
    <PageSkeletonShell label="Loading site details" maxWidth={1280}>
      <PageHeaderSkeleton
        titleWidth="min(240px, 70%)"
        subtitleWidth="min(320px, 88%)"
        actionWidths={[110, 118]}
      />

      <StatStripSkeleton count={4} />

      <TabsSkeleton widths={[94, 104, 88, 112, 84]} />

      <div className="skeleton-card-grid">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card card-pad stack-sm">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <Skeleton width="52%" height={18} />
              <Skeleton width={72} height={20} radius={999} />
            </div>
            <Skeleton width="86%" height={14} />
            <Skeleton width="100%" height={72} />
          </div>
        ))}
      </div>
    </PageSkeletonShell>
  );
}
