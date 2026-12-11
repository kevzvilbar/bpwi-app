import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { shouldBypassSessionAuth } from '../middleware-rules.ts';

describe('middleware session bypass rules', () => {
  it('allows Vercel Cron GET requests to /api/activities/purge-photos and /api/cron/setup-health without session cookie', () => {
    assert.equal(shouldBypassSessionAuth('/api/activities/purge-photos', 'GET'), true);
    assert.equal(shouldBypassSessionAuth('/api/activities/purge-photos', 'get'), true);
    assert.equal(shouldBypassSessionAuth('/api/cron/setup-health', 'GET'), true);
    assert.equal(shouldBypassSessionAuth('/api/cron/setup-health', 'get'), true);
  });

  it('allows PWA service worker and manifest GET requests without session redirect', () => {
    assert.equal(shouldBypassSessionAuth('/sw.js', 'GET'), true);
    assert.equal(shouldBypassSessionAuth('/manifest.webmanifest', 'GET'), true);
    assert.equal(shouldBypassSessionAuth('/sw.js', 'POST'), false);
    assert.equal(shouldBypassSessionAuth('/manifest.webmanifest', 'POST'), false);
  });

  it('requires session authentication for POST cron routes and all other routes', () => {
    assert.equal(shouldBypassSessionAuth('/api/activities/purge-photos', 'POST'), false);
    assert.equal(shouldBypassSessionAuth('/api/cron/setup-health', 'POST'), false);
    assert.equal(shouldBypassSessionAuth('/api/import', 'GET'), false);
    assert.equal(shouldBypassSessionAuth('/api/pm/export', 'GET'), false);
    assert.equal(shouldBypassSessionAuth('/api/reports/leave-export', 'GET'), false);
    assert.equal(shouldBypassSessionAuth('/', 'GET'), false);
  });
});
