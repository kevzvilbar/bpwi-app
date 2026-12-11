import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getDocumentTitle, getMobileHeaderLabel } from '../nav-title.ts';

describe('getDocumentTitle & getMobileHeaderLabel', () => {
  it('returns route-specific browser tab titles for sub-routes', () => {
    assert.equal(getDocumentTitle('/pm', 'BP Waterworks, Inc.', 'Ops'), 'PM Plan · BP Waterworks, Inc.');
    assert.equal(getDocumentTitle('/activities', 'BPWI', 'Ops'), 'Operations Monitor · BPWI');
    assert.equal(getDocumentTitle('/activities', 'BPWI', 'Ops', 'field'), 'My Activities · BPWI');
    assert.equal(getDocumentTitle('/pavia-plant', 'BPWI', 'Ops'), 'Pavia Plant · BPWI');
    assert.equal(getDocumentTitle('/analytics', 'BPWI', 'Ops'), 'Analytics · BPWI');
    assert.equal(getDocumentTitle('/field', 'BPWI', 'Ops'), 'Tasks · BPWI');
    assert.equal(getDocumentTitle('/mobile', 'BPWI', 'Ops'), 'Tasks · BPWI');
    assert.equal(getDocumentTitle('/requests/123', 'BPWI', 'Ops'), 'Change Requests · BPWI');
  });

  it('returns short single-label titles for the mobile phone header', () => {
    assert.equal(getMobileHeaderLabel('/'), 'Schedule');
    assert.equal(getMobileHeaderLabel('/field'), 'Today');
    assert.equal(getMobileHeaderLabel('/activities'), 'Monitor');
    assert.equal(getMobileHeaderLabel('/activities', 'field'), 'My Activities');
    assert.equal(getMobileHeaderLabel('/pm', 'field'), 'PM Plan');
    assert.equal(getMobileHeaderLabel('/pavia-plant'), 'Pavia Plant');
    assert.equal(getMobileHeaderLabel('/analytics'), 'Analytics');
    assert.equal(getMobileHeaderLabel('/operators'), 'Setup');
  });

  it('falls back to orgName and appTitle on the root roster and unknown routes', () => {
    assert.equal(getDocumentTitle('/', 'BP Waterworks, Inc.', 'Plant Operations Schedule'), 'BP Waterworks, Inc. · Plant Operations Schedule');
    assert.equal(getDocumentTitle('/unknown', '', ''), 'BP Waterworks, Inc. · Plant Operations');
    assert.equal(getDocumentTitle('/', 'BP Waterworks, Inc.', 'Operations & Plant Schedule'), 'BP Waterworks, Inc. · Plant Operations');
  });
});
