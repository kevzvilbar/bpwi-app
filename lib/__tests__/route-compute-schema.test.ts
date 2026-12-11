import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseComputeRouteRequest } from '../route-compute-schema.ts';

describe('parseComputeRouteRequest (Zod schema)', () => {
  it('accepts valid stop lists and normalizes travelMode', () => {
    const res = parseComputeRouteRequest({
      stops: [
        { lat: 10.77, lng: 122.54 },
        { lat: 10.78, lng: 122.55 },
      ],
      travelMode: 'two_wheeler',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.stops.length, 2);
      assert.equal(res.travelMode, 'TWO_WHEELER');
    }
  });

  it('defaults unknown travelMode to DRIVE', () => {
    const res = parseComputeRouteRequest({
      stops: [
        { lat: 10.77, lng: 122.54 },
        { lat: 10.78, lng: 122.55 },
      ],
      travelMode: 'TELEPORT',
    });
    assert.equal(res.ok, true);
    if (res.ok) assert.equal(res.travelMode, 'DRIVE');
  });

  it('rejects fewer than 2 stops and missing stops', () => {
    const missing = parseComputeRouteRequest({});
    assert.equal(missing.ok, false);
    const single = parseComputeRouteRequest({ stops: [{ lat: 10.77, lng: 122.54 }] });
    assert.equal(single.ok, false);
  });

  it('rejects > 60 stops and impossible GPS coordinates', () => {
    const tooMany = parseComputeRouteRequest({
      stops: Array.from({ length: 61 }, (_, i) => ({ lat: 10 + i * 0.001, lng: 122.5 })),
    });
    assert.equal(tooMany.ok, false);

    const badGps = parseComputeRouteRequest({
      stops: [
        { lat: 999, lng: 122.54 },
        { lat: 10.78, lng: 122.55 },
      ],
    });
    assert.equal(badGps.ok, false);
  });
});
