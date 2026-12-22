import { useMemo } from 'react';
import { formatShortDayDate } from '@/lib/date';
import { isValidCoordinate } from '@/lib/route-footprints';
import { ACTIVITY_BY_ID } from '@/lib/activity-types';
import MiniLocationMap, { type MiniMapPoint } from '@/components/MiniLocationMap';
import type { SiteDetailViewProps } from './types';

export function SiteLocationMap({ activities, siteName }: Pick<SiteDetailViewProps, 'activities' | 'siteName'>) {
  const gpsPoints = useMemo<MiniMapPoint[]>(() => {
    const seen = new Set<string>();
    const pts: MiniMapPoint[] = [];
    for (const a of activities) {
      if (a.gps_lat == null || a.gps_lng == null || !isValidCoordinate(a.gps_lat, a.gps_lng)) continue;
      const key = `${a.gps_lat.toFixed(4)},${a.gps_lng.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const def = ACTIVITY_BY_ID[a.activity_type];
      pts.push({
        lat: a.gps_lat,
        lng: a.gps_lng,
        label: `${siteName} · ${def?.shortLabel ?? a.activity_type} (${formatShortDayDate(a.activity_date)})`,
        color: def?.color,
      });
      if (pts.length >= 20) break;
    }
    return pts;
  }, [activities, siteName]);
  if (!gpsPoints.length) return null;
  return (
    <section className="card card-pad stack-sm u-grid-column-1-1">
      <div className="row-between-wrap u-gap-8px">
        <strong className="u-font-size-14-5px">Site Location Map</strong>
        <span className="text-secondary-xs tabular-nums">
          {gpsPoints.length} logged GPS point{gpsPoints.length === 1 ? '' : 's'}
        </span>
      </div>
      <MiniLocationMap
        points={gpsPoints}
        height={190}
        title={`Map for ${siteName}`}
      />
    </section>
  );
}
