import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FreeRouteMap from '@/components/FreeRouteMap';
import type { RouteStop } from '@/lib/route-footprints';

const createdMarkers: Array<{ rootEl: HTMLElement; lngLat: [number, number] | null }> = [];

vi.mock('@/lib/maplibre-client', () => ({
  loadMapLibre: async () => {
    class MockLngLatBounds {
      private count = 0;
      extend() {
        this.count += 1;
        return this;
      }
      isEmpty() {
        return this.count === 0;
      }
    }
    class MockPopup {
      private open = false;
      setDOMContent() {
        return this;
      }
      isOpen() {
        return this.open;
      }
      remove() {
        this.open = false;
        return this;
      }
      toggle() {
        this.open = !this.open;
      }
    }
    class MockMarker {
      private rootEl: HTMLElement;
      private lngLat: [number, number] | null = null;
      private popup: MockPopup | null = null;
      constructor(opts: { element: HTMLElement }) {
        this.rootEl = opts.element;
        this.rootEl.classList.add('maplibregl-marker');
      }
      setLngLat(ll: [number, number]) {
        this.lngLat = ll;
        return this;
      }
      getLngLat() {
        return this.lngLat ? { lng: this.lngLat[0], lat: this.lngLat[1] } : { lng: 0, lat: 0 };
      }
      setPopup(p: MockPopup) {
        this.popup = p;
        return this;
      }
      togglePopup() {
        this.popup?.toggle();
      }
      addTo(map: { container: HTMLElement }) {
        map.container.appendChild(this.rootEl);
        createdMarkers.push({ rootEl: this.rootEl, lngLat: this.lngLat });
        return this;
      }
      remove() {
        this.rootEl.remove();
      }
    }
    class MockMap {
      container: HTMLElement;
      private styleListeners: Array<() => void> = [];
      scrollZoom = { disable: () => {} };
      constructor(opts: { container: HTMLElement }) {
        this.container = opts.container;
      }
      addControl() {}
      on(event: string, cb: () => void) {
        if (event === 'style.load') this.styleListeners.push(cb);
      }
      isStyleLoaded() {
        return false;
      }
      setStyle() {}
      resize() {}
      easeTo() {}
      jumpTo() {}
      fitBounds() {}
      remove() {}
    }
    return {
      Map: MockMap,
      Marker: MockMarker,
      Popup: MockPopup,
      NavigationControl: class {},
      LngLatBounds: MockLngLatBounds,
    };
  },
}));

const STOPS: RouteStop[] = [
  {
    id: 'base-hq-start',
    kind: 'base_start',
    sequence: 1,
    lat: 10.7751,
    lng: 122.5432,
    timestamp: null,
    label: 'Pavia Plant',
    sublabel: 'Round-trip departure point',
    color: '#0f172a',
  },
  {
    id: 'act-1',
    kind: 'activity',
    sequence: 2,
    lat: 10.761,
    lng: 122.518,
    timestamp: '2026-12-02T01:00:00Z',
    label: 'Line Flushing',
    sublabel: 'Wakeboard Plant',
    color: '#0284c7',
  },
  {
    id: 'base-hq-end',
    kind: 'base_end',
    sequence: 3,
    lat: 10.7751,
    lng: 122.5432,
    timestamp: null,
    label: 'Pavia Plant (Return)',
    sublabel: 'Round-trip return point',
    color: '#0f172a',
  },
];

describe('FreeRouteMap marker positioning', () => {
  it('preserves maplibregl-marker on every marker root and toggles selection only on inner badge', async () => {
    createdMarkers.length = 0;

    const { rerender } = render(
      <FreeRouteMap
        stops={STOPS}
        routePaths={[]}
        isFallbackLine={false}
        selectedStopId={null}
        onSelectStop={vi.fn()}
        mapStyle="street"
      />,
    );

    await waitFor(() => expect(createdMarkers.length).toBe(3));

    for (const m of createdMarkers) {
      expect(m.rootEl.classList.contains('maplibregl-marker')).toBe(true);
      expect(m.rootEl.classList.contains('bpwi-map-pin')).toBe(false);
      const badge = m.rootEl.querySelector('.bpwi-map-pin');
      expect(badge).not.toBeNull();
      expect(badge?.classList.contains('is-selected')).toBe(false);
    }

    rerender(
      <FreeRouteMap
        stops={STOPS}
        routePaths={[]}
        isFallbackLine={false}
        selectedStopId="act-1"
        onSelectStop={vi.fn()}
        mapStyle="street"
      />,
    );

    await waitFor(() => {
      const selectedBadge = createdMarkers[1]?.rootEl.querySelector('.bpwi-map-pin');
      expect(selectedBadge?.classList.contains('is-selected')).toBe(true);
    });

    for (const m of createdMarkers) {
      expect(m.rootEl.classList.contains('maplibregl-marker')).toBe(true);
      expect(m.rootEl.classList.contains('bpwi-map-pin')).toBe(false);
      expect(m.rootEl.classList.contains('is-selected')).toBe(false);
    }
  });
});
