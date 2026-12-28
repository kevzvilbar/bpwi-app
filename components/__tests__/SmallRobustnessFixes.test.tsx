import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { manilaToday } from '@/lib/date';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchMissingReportSignatures } from '@/lib/accomplishment-api';
import {
  submitActivityLoggerForm,
  type SubmitActivityLoggerParams,
} from '@/components/activity-logger/submit-handler';
import { buildActivitySubmitPayload } from '@/lib/activity-logger-submit';

vi.mock('@/lib/supabase/client', () => ({ supabaseBrowser: () => ({}) }));
vi.mock('@/lib/offline-queue', () => ({
  deleteActivityDraft: vi.fn(),
  deleteOfflinePhotoBlobs: vi.fn(),
}));
vi.mock('@/lib/pm-locations', () => ({
  resolveSavedLocation: () => null,
  validateSingleSavedLocation: () => ({ ok: true, value: 'Site A' }),
}));
vi.mock('@/lib/activities/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/activities/registry')>()),
  validateActivityDetails: () => null,
}));
vi.mock('@/lib/gps-accuracy', () => ({ validateRequiredGps: () => null }));
vi.mock('@/lib/activity-logger-submit', () => ({
  buildActivitySubmitPayload: vi.fn(),
  persistActivitySubmission: vi.fn(),
  uploadPendingActivityPhotos: vi.fn(),
}));

function fakeSb(rows: unknown[]): SupabaseClient {
  return {
    from: () => ({ select: () => ({ in: async () => ({ data: rows, error: null }) }) }),
  } as unknown as SupabaseClient;
}

describe('fetchMissingReportSignatures', () => {
  it('returns an entry for every requested id, even ones the query returned no row for', async () => {
    const map = await fetchMissingReportSignatures(
      fakeSb([{ id: 'a', prepared_signature_data: 'sig-a', checked_signature_data: null }]),
      ['a', 'gone'],
    );
    expect(map).toEqual({
      a: { prepared: 'sig-a', checked: null },
      gone: { prepared: null, checked: null },
    });
  });
});

describe('submitActivityLoggerForm failure handling', () => {
  const onLine = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');
  beforeEach(() => {
    vi.mocked(buildActivitySubmitPayload).mockReset();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    if (onLine) Object.defineProperty(Navigator.prototype, 'onLine', onLine);
  });

  function setup(over: Record<string, unknown> = {}) {
    const setSubmitting = vi.fn();
    const setErrMsg = vi.fn();
    const onSaved = vi.fn();
    const onClose = vi.fn();
    const params = {
      props: {
        orgId: 'org', userId: 'u', date: manilaToday(), role: 'operator', operatorId: 'op',
        editingActivity: null, gensets: [], onSaved, onClose, ...over,
      },
      activityType: 'pump_monitoring', isPaviaOnlyActivity: false, paviaPlantSiteName: 'Pavia Plant',
      siteOrWell: 'Site A', locationCatalog: [], legacyAllowedSites: [], canManagePmLocations: false,
      selectedGensetId: '', leadOpId: 'op', crewOpIds: [], leadOpName: 'Op', performedBySummary: 'Op',
      shiftTypeId: '', areaCodeId: '', blockLot: '', startedHHMM: '', completedHHMM: '', notes: '',
      details: {}, meterCalc: null, gpsLat: null, gpsLng: null, gpsAccuracyM: null, gpsSource: null,
      photos: [], hasSignature: false, sigCanvasRef: { current: null }, preparedSig: null,
      preparedSigTouched: false, isSample: false, joTatJustification: '', draftKey: '',
      newLogIdRef: { current: '' }, clearDraftTimer: vi.fn(), revokeAllObjectUrls: vi.fn(),
      setPhotos: vi.fn(), setDraftRestoredAt: vi.fn(), setSubmitting, setErrMsg,
    } as unknown as SubmitActivityLoggerParams;
    return { params, setSubmitting, setErrMsg, onSaved };
  }

  it('releases the form and shows the error when building the payload throws', async () => {
    vi.mocked(buildActivitySubmitPayload).mockImplementation(() => {
      throw new Error('payload exploded');
    });
    const { params, setSubmitting, setErrMsg } = setup();
    await submitActivityLoggerForm(params);
    expect(setSubmitting).toHaveBeenLastCalledWith(false);
    expect(setErrMsg).toHaveBeenLastCalledWith('payload exploded');
  });

  it('releases the form when saving offline fails (for example browser storage is full)', async () => {
    vi.mocked(buildActivitySubmitPayload).mockReturnValue({
      payload: { photo_urls: [], photo_storage_paths: [] },
      resolvedCompletedAt: null,
      effectiveIsSample: false,
    } as unknown as ReturnType<typeof buildActivitySubmitPayload>);
    Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
    const { params, setSubmitting, setErrMsg, onSaved } = setup({
      onQueuedOffline: vi.fn().mockRejectedValue(new Error('Storage is full')),
    });
    await submitActivityLoggerForm(params);
    expect(setSubmitting).toHaveBeenLastCalledWith(false);
    expect(setErrMsg).toHaveBeenLastCalledWith('Storage is full');
    expect(onSaved).not.toHaveBeenCalled();
  });
});
