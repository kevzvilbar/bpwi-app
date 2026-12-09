import { PageSkeletonShell, Skeleton } from '@/components/ui';

export default function Loading() {
  return (
    <PageSkeletonShell label="Loading schedule" maxWidth={1440}>
      {/* Action & Filter Toolbar */}
      <div
        className="card card-pad-sm"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
      >
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Skeleton width={34} height={34} />
          <Skeleton width={136} height={34} />
          <Skeleton width={34} height={34} />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Skeleton width={88} height={32} radius={999} />
          <Skeleton width={88} height={32} radius={999} />
          <Skeleton width={88} height={32} radius={999} />
        </div>
      </div>

      {/* Paint Palette Bar (desktop only) */}
      <div className="card card-pad-sm desktop-only" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <Skeleton width={110} height={26} radius={999} />
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} width={44} height={26} radius={6} />
        ))}
      </div>

      {/* Desktop Roster Grid Skeleton */}
      <div className="card card-pad desktop-only-grid">
        <div className="stack-xs">
          <Skeleton width="100%" height={34} />
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '160px minmax(0, 1fr)', gap: 8 }}>
              <Skeleton height={26} />
              <Skeleton height={26} />
            </div>
          ))}
        </div>
      </div>

      {/* Mobile Day/Week Schedule Cards Skeleton */}
      <div className="mobile-only-schedule">
        <div className="card card-pad-sm" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Skeleton width={36} height={36} />
          <Skeleton width={140} height={20} />
          <Skeleton width={36} height={36} />
        </div>
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="card card-pad-sm stack-xs">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <Skeleton width="52%" height={17} />
              <Skeleton width={76} height={22} radius={999} />
            </div>
            <Skeleton width="68%" height={13} />
          </div>
        ))}
      </div>
    </PageSkeletonShell>
  );
}
