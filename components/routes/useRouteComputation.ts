'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { reportClientTelemetry } from '@/lib/client-telemetry';
import {
  buildRouteCacheKey,
  buildStraightLineRoute,
  decodeEncodedPolyline,
  type LatLng,
  type RouteLegEstimate,
  type RouteSource,
  type RouteStop,
  type RouteTravelMode,
} from '@/lib/route-footprints';

export type ComputedRouteResult = {
  source: RouteSource;
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  legs: RouteLegEstimate[];
  paths: LatLng[][];
};

/**
 * Fetches, caches, and falls back to straight-line geometry for OSRM route computation.
 */
export function useRouteComputation(stops: RouteStop[], travelMode: RouteTravelMode) {
  const [computedRoute, setComputedRoute] = useState<ComputedRouteResult | null>(null);
  const [routeStatus, setRouteStatus] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });
  const [storeWarning, setStoreWarning] = useState<string | null>(null);
  const routeCacheRef = useRef<Record<string, ComputedRouteResult>>({});

  const stopCoordsKey = useMemo(() => buildRouteCacheKey(stops, travelMode), [stops, travelMode]);

  useEffect(() => {
    if (stops.length < 2) {
      setComputedRoute(null);
      setRouteStatus({ loading: false, error: null });
      return;
    }
    const cached = routeCacheRef.current[stopCoordsKey];
    if (cached) {
      setComputedRoute(cached);
      setRouteStatus({ loading: false, error: null });
      return;
    }

    const controller = new AbortController();
    setRouteStatus({ loading: true, error: null });

    (async () => {
      try {
        const res = await fetch('/api/routes/compute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ stops: stops.map((s) => ({ lat: s.lat, lng: s.lng })), travelMode }),
        });
        const json = (await res.json()) as {
          source?: RouteSource;
          fallbackReason?: string;
          storeWarning?: string;
          totalDistanceMeters?: number;
          totalDurationSeconds?: number;
          legs?: RouteLegEstimate[];
          encodedPolylines?: string[];
          error?: string;
        };
        if (controller.signal.aborted) return;

        setStoreWarning(typeof json.storeWarning === 'string' && json.storeWarning ? json.storeWarning : null);
        if (res.status === 503) {
          reportClientTelemetry({
            event: 'route_compute_503',
            category: json.storeWarning ? 'shared_store_degraded' : 'service_unavailable',
            httpStatus: 503,
            route: '/activities',
            message: json.error || 'Route calculation unavailable (503)',
          });
        }
        if (!res.ok) throw new Error(json.error || `Route calculation failed (HTTP ${res.status})`);
        const paths = (json.encodedPolylines ?? []).map((enc) => decodeEncodedPolyline(enc)).filter((pts) => pts.length >= 2);
        const source: RouteSource = json.source === 'osrm' ? 'osrm' : 'straight-line';
        const result: ComputedRouteResult = {
          source,
          totalDistanceMeters: json.totalDistanceMeters ?? 0,
          totalDurationSeconds: json.totalDurationSeconds ?? 0,
          legs: json.legs ?? [],
          paths,
        };

        if (source === 'osrm') {
          routeCacheRef.current[stopCoordsKey] = result;
          setComputedRoute(result);
          setRouteStatus({ loading: false, error: null });
        } else {
          setComputedRoute(result);
          setRouteStatus({
            loading: false,
            error: json.fallbackReason
              ? `${json.fallbackReason} Showing straight-line distance baseline.`
              : 'Road routing service unavailable. Showing straight-line distance baseline.',
          });
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const fallback = buildStraightLineRoute(stops);
        setComputedRoute({
          source: 'straight-line',
          totalDistanceMeters: fallback.totalDistanceMeters,
          totalDurationSeconds: 0,
          legs: fallback.legs,
          paths: [],
        });
        setRouteStatus({
          loading: false,
          error:
            err instanceof Error
              ? `${err.message} Showing straight-line distance baseline.`
              : 'Road routing unavailable. Showing straight-line distance baseline.',
        });
      }
    })();

    return () => controller.abort();
  }, [stops, travelMode, stopCoordsKey]);

  return { computedRoute, routeStatus, storeWarning };
}
