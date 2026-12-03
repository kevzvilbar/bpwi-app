'use client';

import { useEffect, useMemo, useState } from 'react';
import type { DailyActivityRow } from '@/lib/activity-types';
import { fmtTimeManila } from '@/lib/date';
import { getMapStyleOptions, getPublicTileAdminNotice, resolveMapTileConfig } from '@/lib/map-tiles';
import {
  extractOperatorStops,
  formatDistanceKm,
  formatDuration,
  isValidCoordinate,
  parseLatLngPair,
  summarizeTeamFootprints,
  type BaseHqConfig,
  type RouteStop,
  type RouteTravelMode,
} from '@/lib/route-footprints';
import { resolveOperatorBase, type RouteBaseRow } from '@/lib/route-bases';
import FreeRouteMap, { type FreeMapStyle } from '@/components/FreeRouteMap';
import RouteBasesManager from '@/components/RouteBasesManager';
import RouteStopsList from '@/components/RouteStopsList';
import RoutesTeamOverview from '@/components/RoutesTeamOverview';
import RouteLegacyHqEditor from '@/components/routes/RouteLegacyHqEditor';
import { useRouteComputation } from '@/components/routes/useRouteComputation';
import { AlertBanner, EmptyState, SegmentedTabs, StatCard } from '@/components/ui';

type RouteOp = { id: string; full_name: string; position: string | null };
type RouteArea = { id: string; code: string; name: string | null };

const BASE_HQ_STORAGE_KEY = 'bpwi-base-hq-v1';
const ROUNDTRIP_STORAGE_KEY = 'bpwi-route-roundtrip-enabled';
const TRAVEL_MODE_LABELS: Record<RouteTravelMode, string> = {
  DRIVE: 'Driving',
  TWO_WHEELER: 'Motorcycle',
  WALK: 'Walking',
};
const EMPTY_FOOTPRINT = {
  stops: [] as RouteStop[],
  mappedCount: 0,
  unmappedCount: 0,
  unmappedActivities: [] as DailyActivityRow[],
  straightLineTotalMeters: 0,
  straightLineLegsMeters: [] as number[],
  firstTimestamp: null as string | null,
  lastTimestamp: null as string | null,
};
const MUTED_BOX_STYLE = {
  borderRadius: 8,
  background: 'var(--surface-muted)',
  border: '1px solid var(--border)',
};

function saveHqToStorage(enabled: boolean, label: string, latStr: string, lngStr: string) {
  const coords = parseLatLngPair(latStr, lngStr);
  try {
    if (coords) {
      localStorage.setItem(
        BASE_HQ_STORAGE_KEY,
        JSON.stringify({ enabled, label: label.trim() || 'Main Plant / Base HQ', lat: coords.lat, lng: coords.lng }),
      );
    } else {
      localStorage.removeItem(BASE_HQ_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export default function ActivitiesRoutesTab(p: {
  date: string;
  canVerifyActivity: boolean;
  isAdmin?: boolean;
  orgId?: string;
  canManageRouteBases?: boolean;
  routeBases?: RouteBaseRow[];
  routeBasesTableReady?: boolean;
  onRouteBasesChange?: (next: RouteBaseRow[]) => void;
  operatorId: string | null;
  operators: RouteOp[];
  areas: RouteArea[];
  activities: DailyActivityRow[];
}) {
  const [includeCrew, setIncludeCrew] = useState(true);
  const [travelMode, setTravelMode] = useState<RouteTravelMode>('DRIVE');
  const [mapStyle, setMapStyle] = useState<FreeMapStyle>('street');
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);

  const [localRouteBases, setLocalRouteBases] = useState<RouteBaseRow[]>(() => p.routeBases ?? []);
  useEffect(() => {
    setLocalRouteBases(p.routeBases ?? []);
  }, [p.routeBases]);

  const handleRouteBasesChange = (next: RouteBaseRow[]) => {
    setLocalRouteBases(next);
    p.onRouteBasesChange?.(next);
  };

  const [roundTripEnabled, setRoundTripEnabled] = useState(() => (p.routeBases?.length ?? 0) > 0);
  const [roundTripPrefLoaded, setRoundTripPrefLoaded] = useState(false);
  const [overrideBaseId, setOverrideBaseId] = useState<string>('auto');

  const [baseHqEnabled, setBaseHqEnabled] = useState(false);
  const [baseHqLabel, setBaseHqLabel] = useState('Main Plant / Base HQ');
  const [baseHqLatStr, setBaseHqLatStr] = useState('');
  const [baseHqLngStr, setBaseHqLngStr] = useState('');
  const [hqEditorOpen, setHqEditorOpen] = useState(false);

  useEffect(() => {
    try {
      const savedRt = localStorage.getItem(ROUNDTRIP_STORAGE_KEY);
      if (savedRt === 'true' || savedRt === 'false') {
        setRoundTripEnabled(savedRt === 'true');
        setRoundTripPrefLoaded(true);
      }

      const raw = localStorage.getItem(BASE_HQ_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<BaseHqConfig>;
      if (typeof parsed.label === 'string' && parsed.label.trim()) setBaseHqLabel(parsed.label.trim());
      if (isValidCoordinate(parsed.lat, parsed.lng)) {
        setBaseHqLatStr(String(parsed.lat));
        setBaseHqLngStr(String(parsed.lng));
        if (parsed.enabled) {
          setBaseHqEnabled(true);
          if (savedRt === null) setRoundTripEnabled(true);
        }
      }
    } catch {
      // ignore invalid storage payload
    }
  }, []);

  useEffect(() => {
    if (!roundTripPrefLoaded && localRouteBases.length > 0) {
      setRoundTripEnabled(true);
    }
  }, [localRouteBases.length, roundTripPrefLoaded]);

  const parsedHqCoords = useMemo(() => parseLatLngPair(baseHqLatStr, baseHqLngStr), [baseHqLatStr, baseHqLngStr]);
  const localFallbackBase: BaseHqConfig | null = useMemo(() => {
    if (!baseHqEnabled || !parsedHqCoords) return null;
    return { enabled: true, label: baseHqLabel.trim() || 'Base HQ', lat: parsedHqCoords.lat, lng: parsedHqCoords.lng };
  }, [baseHqEnabled, baseHqLabel, parsedHqCoords]);

  const areaNameById = useMemo(() => {
    const dict: Record<string, string> = {};
    for (const a of p.areas) dict[a.id] = a.name ? `${a.code} (${a.name})` : a.code;
    return dict;
  }, [p.areas]);

  const teamSummary = useMemo(
    () =>
      summarizeTeamFootprints(p.activities, p.operators, {
        date: p.date,
        includeCrew,
        resolveBaseHq: (opId) =>
          resolveOperatorBase(opId, localRouteBases, {
            enabled: roundTripEnabled,
            fallbackBase: localFallbackBase,
          }).base,
      }),
    [p.activities, p.operators, p.date, includeCrew, localRouteBases, roundTripEnabled, localFallbackBase],
  );

  const defaultSelectedOpId = useMemo(() => {
    if (!p.canVerifyActivity) return p.operatorId ?? '';
    const firstWithGps = teamSummary.find((r) => r.mappedCount > 0);
    if (firstWithGps) return firstWithGps.operatorId;
    if (p.operatorId && p.operators.some((o) => o.id === p.operatorId)) return p.operatorId;
    return p.operators[0]?.id ?? '';
  }, [p.canVerifyActivity, p.operatorId, p.operators, teamSummary]);

  const [selectedOpId, setSelectedOpId] = useState<string>(defaultSelectedOpId);

  useEffect(() => {
    if (!p.canVerifyActivity) {
      setSelectedOpId(p.operatorId ?? '');
    } else if (!selectedOpId || !p.operators.some((o) => o.id === selectedOpId)) {
      setSelectedOpId(defaultSelectedOpId);
    }
  }, [p.canVerifyActivity, p.operatorId, p.operators, selectedOpId, defaultSelectedOpId]);

  const effectiveOpId = p.canVerifyActivity ? selectedOpId : p.operatorId ?? '';

  useEffect(() => {
    setOverrideBaseId('auto');
  }, [effectiveOpId]);

  const autoBaseResolution = useMemo(
    () =>
      resolveOperatorBase(effectiveOpId, localRouteBases, {
        enabled: roundTripEnabled,
        fallbackBase: localFallbackBase,
      }),
    [effectiveOpId, localRouteBases, roundTripEnabled, localFallbackBase],
  );

  const activeBaseResolution = useMemo(
    () =>
      resolveOperatorBase(effectiveOpId, localRouteBases, {
        enabled: roundTripEnabled,
        overrideBaseId,
        fallbackBase: localFallbackBase,
      }),
    [effectiveOpId, localRouteBases, roundTripEnabled, overrideBaseId, localFallbackBase],
  );

  const baseHqConfig = activeBaseResolution.base;

  const footprint = useMemo(() => {
    if (!effectiveOpId) return EMPTY_FOOTPRINT;
    return extractOperatorStops(p.activities, {
      date: p.date,
      operatorId: effectiveOpId,
      includeCrew,
      baseHq: baseHqConfig,
      areaNameById,
    });
  }, [p.activities, p.date, effectiveOpId, includeCrew, baseHqConfig, areaNameById]);

  useEffect(() => {
    setSelectedStopId(null);
  }, [effectiveOpId, p.date, includeCrew, baseHqConfig]);

  const { computedRoute, routeStatus, storeWarning } = useRouteComputation(footprint.stops, travelMode);

  const selectedOp = useMemo(
    () => p.operators.find((o) => o.id === effectiveOpId) ?? null,
    [p.operators, effectiveOpId],
  );

  const toggleRoundTrip = () => {
    const next = !roundTripEnabled;
    if (next && localRouteBases.length === 0 && !parsedHqCoords) {
      setHqEditorOpen(true);
      return;
    }
    setRoundTripEnabled(next);
    setRoundTripPrefLoaded(true);
    try {
      localStorage.setItem(ROUNDTRIP_STORAGE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
    if (localRouteBases.length === 0 && parsedHqCoords) {
      setBaseHqEnabled(next);
      saveHqToStorage(next, baseHqLabel, baseHqLatStr, baseHqLngStr);
    }
  };

  const applyHqCoords = (latStr: string, lngStr: string) => {
    setBaseHqLatStr(latStr);
    setBaseHqLngStr(lngStr);
    setBaseHqEnabled(true);
    setRoundTripEnabled(true);
    setRoundTripPrefLoaded(true);
    saveHqToStorage(true, baseHqLabel, latStr, lngStr);
  };

  const totalLogsForOp = footprint.mappedCount + footprint.unmappedCount;
  const activeOpsWithGps = teamSummary.filter((r) => r.mappedCount > 0).length;
  const isFallbackLine = !computedRoute || computedRoute.source === 'straight-line' || computedRoute.paths.length === 0;
  const tileConfig = resolveMapTileConfig(mapStyle);
  const publicTileNotice = p.isAdmin ? getPublicTileAdminNotice(mapStyle, tileConfig) : null;

  const roadDistValue =
    footprint.stops.length < 2
      ? '0.00 km'
      : routeStatus.loading
        ? 'Calculating…'
        : computedRoute
          ? formatDistanceKm(computedRoute.totalDistanceMeters)
          : '—';
  const roadDistSubtitle =
    footprint.stops.length < 2
      ? 'Needs at least 2 GPS points'
      : computedRoute?.source === 'straight-line'
        ? 'Straight-line fallback (road router unavailable)'
        : computedRoute
          ? `${TRAVEL_MODE_LABELS[travelMode]} OSRM route${baseHqConfig ? ` · ${baseHqConfig.label}` : ''}`
          : 'Road route unavailable';
  const travelTimeValue =
    footprint.stops.length < 2
      ? '0 min'
      : routeStatus.loading
        ? 'Calculating…'
        : computedRoute?.source === 'osrm'
          ? formatDuration(computedRoute.totalDurationSeconds)
          : '—';
  const coverageSubtitle =
    footprint.unmappedCount > 0
      ? `${footprint.unmappedCount} log${footprint.unmappedCount === 1 ? '' : 's'} missing GPS`
      : totalLogsForOp > 0
        ? '100% of logs have GPS'
        : 'No activities logged on date';

  return (
    <div className="stack-md">
      <div className="card card-pad stack-md">
        <div className="row-between-wrap">
          <div>
            <strong style={{ fontSize: 15 }}>Daily Field Footprints &amp; Travel Distance ({p.date})</strong>
            <div className="text-secondary-sm">
              Plots chronological GPS check-ins on the map and estimates road distance using configured OSRM routing.
            </div>
          </div>
          {p.canVerifyActivity && (
            <span className="text-secondary-sm font-bold">
              {activeOpsWithGps} of {p.operators.length} staff with GPS pins on {p.date}
            </span>
          )}
        </div>

        <div className="row-wrap" style={{ alignItems: 'end', gap: 10 }}>
          {p.canVerifyActivity ? (
            <label className="field-label" style={{ flex: '1 1 200px', minWidth: 0 }}>
              <span>Operator / Field Staff</span>
              <select className="input" value={selectedOpId} onChange={(e) => setSelectedOpId(e.target.value)}>
                {p.operators.map((op) => {
                  const row = teamSummary.find((r) => r.operatorId === op.id);
                  return (
                    <option key={op.id} value={op.id}>
                      {op.full_name} ({row && row.mappedCount > 0 ? `${row.mappedCount} GPS` : '0 GPS'})
                    </option>
                  );
                })}
              </select>
            </label>
          ) : (
            <div className="card-pad-xs text-sm" style={{ ...MUTED_BOX_STYLE, minHeight: 38, display: 'flex', alignItems: 'center' }}>
              Viewing your route: <b>{selectedOp?.full_name ?? 'Unlinked Operator Account'}</b>
            </div>
          )}

          <label className="field-label">
            <span>Travel Mode</span>
            <select className="input" value={travelMode} onChange={(e) => setTravelMode(e.target.value as RouteTravelMode)}>
              <option value="DRIVE">Driving (Service Vehicle)</option>
              <option value="TWO_WHEELER">Motorcycle (Road Profile)</option>
              <option value="WALK">Walking</option>
            </select>
          </label>

          <div className="field-label">
            <span>Activity Role Scope</span>
            <SegmentedTabs
              ariaLabel="Activity role scope"
              size="sm"
              value={includeCrew ? 'all' : 'lead'}
              onChange={(v) => setIncludeCrew(v === 'all')}
              items={[{ id: 'lead', label: 'Lead Only' }, { id: 'all', label: 'Lead + Crew' }]}
            />
          </div>

          <div className="field-label" style={{ flex: '1 1 240px', minWidth: 0 }}>
            <span>Starting Base (Round-Trip)</span>
            <div className="row-xs" style={{ flexWrap: 'wrap' }}>
              {localRouteBases.length > 0 ? (
                <select
                  className="input"
                  aria-label="Starting Base"
                  value={roundTripEnabled ? overrideBaseId : 'none'}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'none') {
                      setRoundTripEnabled(false);
                      setRoundTripPrefLoaded(true);
                      setOverrideBaseId('auto');
                      try {
                        localStorage.setItem(ROUNDTRIP_STORAGE_KEY, 'false');
                      } catch {
                        // ignore
                      }
                    } else {
                      setRoundTripEnabled(true);
                      setRoundTripPrefLoaded(true);
                      setOverrideBaseId(val);
                      try {
                        localStorage.setItem(ROUNDTRIP_STORAGE_KEY, 'true');
                      } catch {
                        // ignore
                      }
                    }
                  }}
                  style={{ flex: '1 1 170px', minWidth: 0 }}
                >
                  <option value="auto">
                    Auto: {autoBaseResolution.base ? autoBaseResolution.base.label : 'Stops Only'}
                  </option>
                  {localRouteBases.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}{b.is_default ? ' (Default)' : ''}
                    </option>
                  ))}
                  <option value="none">Off (Stops Only)</option>
                </select>
              ) : (
                <button
                  type="button"
                  className={`btn ${roundTripEnabled && baseHqConfig ? 'btn-primary' : ''}`}
                  onClick={toggleRoundTrip}
                >
                  {roundTripEnabled && baseHqConfig ? '✓ Round-Trip On' : 'Off (Stops Only)'}
                </button>
              )}
              <button type="button" className="btn" onClick={() => setHqEditorOpen((v) => !v)}>
                {hqEditorOpen
                  ? 'Hide Starting Bases'
                  : p.orgId && p.routeBasesTableReady !== false
                    ? p.canManageRouteBases
                      ? 'Manage Starting Bases'
                      : 'View Starting Bases'
                    : 'Set Base HQ'}
              </button>
            </div>
          </div>
        </div>

        {hqEditorOpen && p.orgId && p.routeBasesTableReady !== false && (
          <RouteBasesManager
            orgId={p.orgId}
            canManage={Boolean(p.canManageRouteBases ?? p.isAdmin)}
            isAdmin={p.isAdmin}
            tableReady={p.routeBasesTableReady ?? true}
            routeBases={localRouteBases}
            operators={p.operators}
            firstStopCoords={
              (() => {
                const firstAct = footprint.stops.find((s) => s.kind === 'activity');
                return firstAct ? { lat: firstAct.lat, lng: firstAct.lng, sequence: firstAct.sequence } : null;
              })()
            }
            onRouteBasesChange={handleRouteBasesChange}
            onClose={() => setHqEditorOpen(false)}
          />
        )}

        {(!p.orgId || p.routeBasesTableReady === false) && (
          <RouteLegacyHqEditor
            open={hqEditorOpen}
            isAdmin={p.isAdmin}
            routeBasesTableReady={p.routeBasesTableReady}
            baseHqLabel={baseHqLabel}
            setBaseHqLabel={setBaseHqLabel}
            baseHqLatStr={baseHqLatStr}
            setBaseHqLatStr={setBaseHqLatStr}
            baseHqLngStr={baseHqLngStr}
            setBaseHqLngStr={setBaseHqLngStr}
            parsedHqCoords={parsedHqCoords}
            stops={footprint.stops}
            onApplyHqCoords={applyHqCoords}
            onClearHq={() => {
              setBaseHqEnabled(false);
              setBaseHqLatStr('');
              setBaseHqLngStr('');
              saveHqToStorage(false, baseHqLabel, '', '');
            }}
          />
        )}
      </div>

      {!p.canVerifyActivity && !effectiveOpId && (
        <div className="card card-pad text-secondary-sm">
          Your user account is not linked to an operator profile yet. Ask an administrator in Setup to link your account to view your daily footprints.
        </div>
      )}

      {effectiveOpId && (
        <div className="grid-auto-sm">
          <StatCard label="EST. ROAD DISTANCE" value={roadDistValue} subtitle={roadDistSubtitle} />
          <StatCard
            label="EST. TRAVEL TIME"
            value={travelTimeValue}
            subtitle={
              footprint.firstTimestamp && footprint.lastTimestamp
                ? `Logs: ${fmtTimeManila(footprint.firstTimestamp)} → ${fmtTimeManila(footprint.lastTimestamp)}`
                : 'No timestamped GPS stops'
            }
          />
          <StatCard label="STRAIGHT-LINE DISTANCE" value={formatDistanceKm(footprint.straightLineTotalMeters)} subtitle="Point-to-point Haversine baseline" />
          <StatCard
            label="GPS LOG COVERAGE"
            value={`${footprint.mappedCount} / ${totalLogsForOp}`}
            subtitleTone={footprint.unmappedCount > 0 ? 'warn' : 'default'}
            subtitle={coverageSubtitle}
          />
        </div>
      )}

      {routeStatus.error && <AlertBanner tone="warn">{routeStatus.error}</AlertBanner>}
      {p.isAdmin && storeWarning && (
        <AlertBanner tone="warn"><strong>Shared route store degraded:</strong> {storeWarning}</AlertBanner>
      )}

      {effectiveOpId && (
        <div className="routes-desktop-split">
          <div className="card card-pad-sm stack-sm" style={{ minWidth: 0 }}>
            <div className="row-between-wrap">
              <div>
                <strong style={{ fontSize: 14 }}>
                  Route Map — {selectedOp?.full_name ?? 'Operator'} ({footprint.stops.length} plotted point{footprint.stops.length === 1 ? '' : 's'})
                </strong>
                <div className="text-secondary-xs">Click any numbered pin to inspect the activity log</div>
              </div>
              <SegmentedTabs
                ariaLabel="Map style"
                size="sm"
                value={mapStyle}
                onChange={setMapStyle}
                items={getMapStyleOptions()}
              />
            </div>

            {footprint.stops.length === 0 ? (
              <EmptyState
                minHeight={300}
                title={`No GPS footprints recorded for ${selectedOp?.full_name ?? 'this operator'} on ${p.date}.`}
                description={
                  footprint.unmappedCount > 0
                    ? `${footprint.unmappedCount} activity log(s) exist on this date without captured GPS coordinates.`
                    : 'Field operators can capture GPS automatically using the GPS button inside the Activity Logger.'
                }
              />
            ) : (
              <div style={{ width: '100%', height: 'clamp(340px, 56vh, 520px)', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--border)' }}>
                <FreeRouteMap
                  stops={footprint.stops}
                  routePaths={computedRoute?.paths ?? []}
                  isFallbackLine={isFallbackLine}
                  selectedStopId={selectedStopId}
                  onSelectStop={setSelectedStopId}
                  mapStyle={mapStyle}
                />
              </div>
            )}

            {publicTileNotice && (
              <AlertBanner tone="warn"><strong>Public map tiles active:</strong> {publicTileNotice}</AlertBanner>
            )}
            <div className="text-secondary-xs">
              Location note: Coordinates reflect operator-initiated GPS check-ins captured when submitting daily field activities. Active map tiles: {tileConfig.providerLabel}; road distances computed via server-side OSRM routing with straight-line fallback.
            </div>
          </div>

          <div style={{ maxHeight: 520, overflowY: 'auto', minWidth: 0 }}>
            <RouteStopsList
              stops={footprint.stops}
              unmappedActivities={footprint.unmappedActivities}
              straightLineLegsMeters={footprint.straightLineLegsMeters}
              computedRoute={computedRoute}
              selectedStopId={selectedStopId}
              onSelectStop={setSelectedStopId}
            />
          </div>
        </div>
      )}

      {p.canVerifyActivity && (
        <RoutesTeamOverview
          date={p.date}
          teamSummary={teamSummary}
          selectedOpId={effectiveOpId}
          onSelectOperator={setSelectedOpId}
        />
      )}
    </div>
  );
}
