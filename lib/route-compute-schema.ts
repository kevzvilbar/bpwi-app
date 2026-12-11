import { z } from 'zod';
import { isValidCoordinate, type LatLng, type RouteTravelMode } from './route-footprints.ts';

const ALLOWED_MODES = new Set<RouteTravelMode>(['DRIVE', 'TWO_WHEELER', 'WALK']);

const stopSchema = z
  .object({
    lat: z.unknown(),
    lng: z.unknown(),
  })
  .refine((s) => isValidCoordinate(s.lat, s.lng), {
    message: 'One or more GPS coordinates are invalid',
  })
  .transform((s): LatLng => ({ lat: s.lat as number, lng: s.lng as number }));

const computeRouteBodySchema = z.object({
  stops: z
    .array(stopSchema)
    .min(2, 'At least 2 GPS stops are required to compute a route')
    .max(60, 'Maximum 60 stops per route calculation'),
  travelMode: z.unknown().optional(),
});

export function parseComputeRouteRequest(
  raw: unknown,
): { ok: true; stops: LatLng[]; travelMode: RouteTravelMode } | { ok: false; error: string } {
  const parsed = computeRouteBodySchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    // Preserve friendly error messages when `stops` is missing or not an array
    if (first?.path[0] === 'stops' && first.code === 'invalid_type') {
      return { ok: false, error: 'At least 2 GPS stops are required to compute a route' };
    }
    return { ok: false, error: first?.message || 'Invalid route computation payload' };
  }

  const rawMode =
    typeof parsed.data.travelMode === 'string'
      ? (parsed.data.travelMode.toUpperCase() as RouteTravelMode)
      : 'DRIVE';
  const travelMode: RouteTravelMode = ALLOWED_MODES.has(rawMode) ? rawMode : 'DRIVE';
  return { ok: true, stops: parsed.data.stops, travelMode };
}
