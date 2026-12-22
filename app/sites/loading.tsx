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
      <div className="card card-pad-sm u-1a87edb">
        <div className="u-2075ffb">
          <Skeleton width={70} height={30} radius={7} />
          <Skeleton width={92} height={30} radius={7} />
          <Skeleton width={76} height={30} radius={7} />
          <Skeleton width={104} height={30} radius={7} />
        </div>
        <Skeleton width="min(260px, 100%)" height={34} className="x-cba7fa" />
      </div>

      {/* Site cards grid */}
      <div className="site-grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="card card-pad stack-xs x-adc0b6">
            <div className="u-f1fe4eb">
              <Skeleton width="55%" height={18} />
              <Skeleton width={68} height={20} radius={999} />
            </div>
            <Skeleton width="78%" height={13} />
            <div className="x-98a76a">
              <Skeleton width={74} height={20} radius={999} />
              <Skeleton width={82} height={20} radius={999} />
            </div>
            <div className="x-eadda5">
              <Skeleton width="48%" height={12} />
              <Skeleton width={64} height={12} />
            </div>
          </div>
        ))}
      </div>
    </PageSkeletonShell>
  );
}
