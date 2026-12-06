'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import type * as MapLibreGL from 'maplibre-gl';
import { buildRasterMapStyle, resolveMapTileConfig } from '@/lib/map-tiles';
import { loadMapLibre } from '@/lib/maplibre-client';

export interface MiniMapPoint {
  lat: number;
  lng: number;
  label: string;
  color?: string;
}

export interface MiniLocationMapProps {
  points: MiniMapPoint[];
  height?: number;
  title?: string;
}

function hasWebGLSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

function resolveStreetStyle(): string | MapLibreGL.StyleSpecification {
  const tileConfig = resolveMapTileConfig('street');
  if (tileConfig.kind === 'vector-style') {
    return tileConfig.url;
  }
  return buildRasterMapStyle(tileConfig) as unknown as MapLibreGL.StyleSpecification;
}

/**
 * Compact, CSP-safe MapLibre location map for Activity Detail and Site Hub views.
 * Gracefully renders a static coordinate card when WebGL is unavailable (e.g. headless tests).
 */
export default function MiniLocationMap({
  points,
  height = 170,
  title = 'Location map',
}: MiniLocationMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [fallbackMode, setFallbackMode] = useState<boolean>(false);

  const primary = points[0];
  const pointsKey = points.map((pt) => `${pt.lat.toFixed(5)},${pt.lng.toFixed(5)}:${pt.color ?? ''}`).join('|');

  useEffect(() => {
    if (points.length === 0) return;
    if (!hasWebGLSupport()) {
      setFallbackMode(true);
      return;
    }

    let cancelled = false;
    let map: MapLibreGL.Map | null = null;
    const markers: MapLibreGL.Marker[] = [];

    const init = async () => {
      const container = containerRef.current;
      if (!container) return;
      try {
        const ml = await loadMapLibre();
        if (cancelled || !containerRef.current) return;

        const first = points[0];
        map = new ml.Map({
          container: containerRef.current,
          style: resolveStreetStyle(),
          center: [first.lng, first.lat],
          zoom: 15.2,
          attributionControl: false,
        });

        map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');

        const bounds = new ml.LngLatBounds();
        for (const pt of points) {
          const pinEl = document.createElement('div');
          pinEl.style.width = '14px';
          pinEl.style.height = '14px';
          pinEl.style.borderRadius = '999px';
          pinEl.style.background = pt.color || '#0f6e8c';
          pinEl.style.border = '2.5px solid #ffffff';
          pinEl.style.boxShadow = '0 2px 6px rgba(15, 23, 42, 0.35)';

          const popup = new ml.Popup({ offset: 12 }).setText(
            `${pt.label} (${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)})`,
          );

          const marker = new ml.Marker({ element: pinEl })
            .setLngLat([pt.lng, pt.lat])
            .setPopup(popup)
            .addTo(map);
          markers.push(marker);
          bounds.extend([pt.lng, pt.lat]);
        }

        if (points.length > 1) {
          map.fitBounds(bounds, { padding: 36, maxZoom: 16, duration: 0 });
        }
      } catch {
        if (!cancelled) setFallbackMode(true);
      }
    };

    void init();

    return () => {
      cancelled = true;
      for (const m of markers) m.remove();
      map?.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey]);

  if (!primary) return null;

  return (
    <div
      className="bpwi-map-container"
      role="region"
      title={title}
      aria-label={title}
      style={{
        height,
        width: '100%',
        borderRadius: 10,
        overflow: 'hidden',
        border: '1px solid var(--border)',
        background: 'var(--surface-muted)',
        position: 'relative',
      }}
    >
      {fallbackMode ? (
        <div
          className="gps-locator-box"
          style={{ height: '100%', border: 'none', borderRadius: 0 }}
        >
          <div className="row-sm" style={{ gap: 10 }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
              <circle cx="12" cy="10" r="3" />
            </svg>
            <div>
              <div className="font-bold text-sm" style={{ color: 'var(--text)' }}>
                {primary.label}
              </div>
              <div className="text-secondary-xs tabular-nums">
                Lat {primary.lat.toFixed(5)} · Lng {primary.lng.toFixed(5)}
                {points.length > 1 ? ` (+${points.length - 1} more)` : ''}
              </div>
            </div>
          </div>
          <a
            href={`https://maps.google.com/?q=${primary.lat},${primary.lng}`}
            target="_blank"
            rel="noreferrer"
            className="btn btn-xs"
          >
            Open Map
          </a>
        </div>
      ) : (
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      )}
    </div>
  );
}
