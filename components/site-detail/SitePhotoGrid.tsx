import { formatShortDayDate } from '@/lib/date';
import { ACTIVITY_BY_ID } from '@/lib/activity-types';
import { resolveActivityPhotoUrl } from '@/lib/activity-media';
import type { SitePhotoEntry } from '@/lib/site-detail';
import { EmptyState } from '@/components/ui';

interface Props {
  photos: readonly SitePhotoEntry[];
  siteName: string;
  limit?: number;
}

export function SitePhotoGrid({ photos, siteName, limit }: Props) {
  const slice = limit ? photos.slice(0, limit) : photos;
  if (slice.length === 0) {
    return <EmptyState minHeight={110} title="No active field photos for this site" />;
  }
  return (
    <div className="site-photo-grid">
      {slice.map((ph) => {
        const src = resolveActivityPhotoUrl(ph.url, ph.storagePath);
        const def = ACTIVITY_BY_ID[ph.activityType];
        return (
          <a
            key={ph.id}
            href={src}
            target="_blank"
            rel="noreferrer"
            className="card stack-xs site-photo-link"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={`${siteName} ${def?.shortLabel ?? ph.activityType}`} className="detail-photo-thumb" />
            <div className="text-secondary-xs truncate">
              {def?.shortLabel ?? ph.activityType} · {formatShortDayDate(ph.activityDate)}
            </div>
          </a>
        );
      })}
    </div>
  );
}
