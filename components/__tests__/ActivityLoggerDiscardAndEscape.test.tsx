import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DialogA11y from '@/components/DialogA11y';
import ActivityLoggerModal, {
  type LoggerArea,
  type LoggerAssignment,
  type LoggerOperator,
  type LoggerShift,
} from '@/components/ActivityLoggerModal';
import { buildActivityPhotoUrl } from '@/lib/activity-media';
import { INITIAL_ACTIVITY_DETAIL_FIELDS } from '@/lib/activity-logger-details';
import * as imageCompress from '@/lib/image-compress';
import * as offlineQueue from '@/lib/offline-queue';
import type { DailyActivityRow } from '@/lib/activity-types';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

const storageRemoveMock = vi.fn<(paths: string[]) => Promise<{ error: { message: string } | null }>>();
const storageUploadMock = vi.fn<() => Promise<{ error: { message: string } | null }>>();

vi.mock('@/lib/supabase/client', () => ({
  supabaseBrowser: () => ({
    storage: {
      from: (bucket: string) => {
        if (bucket !== 'activity-media') {
          throw new Error(`Unexpected bucket: ${bucket}`);
        }
        return {
          upload: storageUploadMock,
          remove: storageRemoveMock,
        };
      },
    },
    from: () => ({
      insert: () => ({ select: () => ({ single: vi.fn() }) }),
      update: () => ({ eq: () => ({ select: () => ({ single: vi.fn() }) }) }),
    }),
  }),
}));

const OPERATORS: LoggerOperator[] = [
  { id: 'op-1', full_name: 'Alice Santos', position: 'Senior Operator' },
];
const AREAS: LoggerArea[] = [
  { id: 'area-pl', code: 'PL', name: 'Main Plant', category: 'station', sub_sites: ['Well 1'] },
];
const SHIFTS: LoggerShift[] = [
  { id: 'shift-day', code: 'D1', description: 'Day Shift', is_off: false },
];
const ASSIGNMENTS: LoggerAssignment[] = [
  { operator_id: 'op-1', shift_type_id: 'shift-day', area_code_id: 'area-pl' },
];

const BASE_PROPS = {
  open: true,
  orgId: ORG_ID,
  userId: 'user-op',
  role: 'operator',
  operatorId: 'op-1',
  date: '2026-04-10',
  operators: OPERATORS,
  areas: AREAS,
  shifts: SHIFTS,
  assignments: ASSIGNMENTS,
  sampleOnly: false,
};

function makeEditingActivity(overrides: Partial<DailyActivityRow> = {}): DailyActivityRow {
  const saved1 = `${ORG_ID}/2026-04-10/saved-1.webp`;
  const savedLegacy = `${ORG_ID}/2026-04-10/saved-legacy.jpg`;
  return {
    id: 'act-edit-1',
    organization_id: ORG_ID,
    activity_date: '2026-04-10',
    logged_by: 'user-op',
    lead_operator_id: 'op-1',
    crew_operator_ids: [],
    shift_type_id: 'shift-day',
    area_code_id: 'area-pl',
    site_or_well: 'Well 1',
    block_lot: null,
    activity_type: 'pump_monitoring',
    pm_task_id: null,
    status: 'submitted',
    started_at: null,
    completed_at: '2026-04-10T08:00:00+08:00',
    gps_lat: 14.5995,
    gps_lng: 120.9842,
    notes: 'Existing saved log',
    details: {},
    photo_urls: [
      buildActivityPhotoUrl(saved1),
      `https://example.supabase.co/storage/v1/object/public/activity-media/${savedLegacy}`,
    ],
    photo_storage_paths: [saved1],
    photos_expires_at: null,
    photos_purged_at: null,
    verified_by: null,
    verified_at: null,
    review_note: null,
    is_sample: false,
    created_at: '2026-04-10T08:00:00Z',
    updated_at: '2026-04-10T08:00:00Z',
    ...overrides,
  };
}

describe('ActivityLoggerModal discard photo cleanup & Escape dialog behavior', () => {
  const originalOnLineDescriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, 'onLine');

  beforeEach(() => {
    vi.clearAllMocks();
    storageRemoveMock.mockResolvedValue({ error: null });
    storageUploadMock.mockResolvedValue({ error: null });
    vi.spyOn(offlineQueue, 'loadActivityDraft').mockResolvedValue(null);
    vi.spyOn(offlineQueue, 'saveActivityDraft').mockResolvedValue(true);
    vi.spyOn(offlineQueue, 'deleteActivityDraft').mockResolvedValue();
    vi.spyOn(offlineQueue, 'deleteOfflinePhotoBlobs').mockResolvedValue();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalOnLineDescriptor) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalOnLineDescriptor);
    } else {
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        value: true,
      });
    }
  });

  it('closes the "Discard unsaved activity log?" prompt on the second Escape press with DialogA11y active', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <>
        <DialogA11y />
        <ActivityLoggerModal {...BASE_PROPS} onClose={onClose} onSaved={vi.fn()} />
      </>,
    );

    const notesInput = screen.getByLabelText(/Field Notes \/ Observations/i);
    await user.type(notesInput, 'Pressure check note');

    // First Escape opens the discard prompt
    await user.keyboard('{Escape}');
    expect(screen.getByText('Discard unsaved activity log?')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    // Second Escape closes ONLY the discard prompt and keeps the form open with unsaved edits
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Discard unsaved activity log?')).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Field Notes \/ Observations/i)).toHaveValue('Pressure check note');

    // Third Escape reopens the discard prompt again
    await user.keyboard('{Escape}');
    expect(screen.getByText('Discard unsaved activity log?')).toBeInTheDocument();

    // Confirming Discard closes the modal
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes a clean form on a single Escape press and calls onClose exactly once with DialogA11y active', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <>
        <DialogA11y />
        <ActivityLoggerModal {...BASE_PROPS} onClose={onClose} onSaved={vi.fn()} />
      </>,
    );

    await user.keyboard('{Escape}');
    expect(screen.queryByText('Discard unsaved activity log?')).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('deletes uploaded photos from Supabase Storage when clicking X or choosing Discard on a new log', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const path1 = `${ORG_ID}/2026-04-10/new-photo-1.webp`;
    const path2 = `${ORG_ID}/2026-04-10/new-photo-2.webp`;

    vi.spyOn(imageCompress, 'uploadActivityPhoto')
      .mockResolvedValueOnce({ url: buildActivityPhotoUrl(path1), storagePath: path1, savedBytes: 512 })
      .mockResolvedValueOnce({ url: buildActivityPhotoUrl(path2), storagePath: path2, savedBytes: 512 });

    render(
      <>
        <DialogA11y />
        <ActivityLoggerModal {...BASE_PROPS} onClose={onClose} onSaved={vi.fn()} />
      </>,
    );

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const file1 = new File(['img-1'], 'photo1.jpg', { type: 'image/jpeg' });
    const file2 = new File(['img-2'], 'photo2.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [file1, file2] } });

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Remove photo' })).toHaveLength(2);
    });

    // Clicking X on the first photo removes it from Storage immediately
    await user.click(screen.getAllByRole('button', { name: 'Remove photo' })[0]);
    await waitFor(() => {
      expect(storageRemoveMock).toHaveBeenCalledWith([path1]);
    });
    expect(screen.getAllByRole('button', { name: 'Remove photo' })).toHaveLength(1);

    // Cancelling and clicking Discard deletes the remaining uploaded photo from Storage
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Discard unsaved activity log?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Discard' }));

    await waitFor(() => {
      expect(storageRemoveMock).toHaveBeenCalledWith([path2]);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves saved-log photos alone in edit mode while deleting newly uploaded photos on X remove or Discard', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const editingActivity = makeEditingActivity();
    const newPathA = `${ORG_ID}/2026-04-10/edit-new-a.webp`;
    const newPathB = `${ORG_ID}/2026-04-10/edit-new-b.webp`;

    vi.spyOn(imageCompress, 'uploadActivityPhoto')
      .mockResolvedValueOnce({ url: buildActivityPhotoUrl(newPathA), storagePath: newPathA, savedBytes: 256 })
      .mockResolvedValueOnce({ url: buildActivityPhotoUrl(newPathB), storagePath: newPathB, savedBytes: 256 });

    render(
      <>
        <DialogA11y />
        <ActivityLoggerModal
          {...BASE_PROPS}
          editingActivity={editingActivity}
          onClose={onClose}
          onSaved={vi.fn()}
        />
      </>,
    );

    // Existing saved photos (2) are hydrated
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Remove photo' })).toHaveLength(2);
    });

    // Upload 2 new photos during edit
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: {
        files: [
          new File(['new-a'], 'a.jpg', { type: 'image/jpeg' }),
          new File(['new-b'], 'b.jpg', { type: 'image/jpeg' }),
        ],
      },
    });
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Remove photo' })).toHaveLength(4);
    });

    // Remove saved photo #1 (direct path) -> MUST NOT call storage.remove
    await user.click(screen.getAllByRole('button', { name: 'Remove photo' })[0]);
    expect(storageRemoveMock).not.toHaveBeenCalled();

    // Remove newly uploaded photo A (now at index 1) -> MUST delete ONLY newPathA
    await user.click(screen.getAllByRole('button', { name: 'Remove photo' })[1]);
    await waitFor(() => {
      expect(storageRemoveMock).toHaveBeenCalledTimes(1);
      expect(storageRemoveMock).toHaveBeenCalledWith([newPathA]);
    });

    // Discard edits -> MUST delete ONLY newPathB, leaving savedLegacy untouched
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Discard' }));

    await waitFor(() => {
      expect(storageRemoveMock).toHaveBeenCalledTimes(2);
      expect(storageRemoveMock).toHaveBeenLastCalledWith([newPathB]);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('cleans up an in-flight upload if the operator discards before the upload finishes', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const latePath = `${ORG_ID}/2026-04-10/late-upload.webp`;

    let resolveUpload!: (val: { url: string; storagePath: string | null; savedBytes: number }) => void;
    vi.spyOn(imageCompress, 'uploadActivityPhoto').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveUpload = resolve;
        }),
    );

    render(
      <>
        <DialogA11y />
        <ActivityLoggerModal {...BASE_PROPS} onClose={onClose} onSaved={vi.fn()} />
      </>,
    );

    await user.type(screen.getByLabelText(/Field Notes \/ Observations/i), 'Started note');
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(['late'], 'late.jpg', { type: 'image/jpeg' })] },
    });

    // Discard while upload is still in-flight
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Upload resolves after Discard -> must immediately remove the orphaned object
    resolveUpload({ url: buildActivityPhotoUrl(latePath), storagePath: latePath, savedBytes: 128 });
    await waitFor(() => {
      expect(storageRemoveMock).toHaveBeenCalledWith([latePath]);
    });
  });

  it('deletes uploaded photos from a restored draft when clicking Start Fresh', async () => {
    const user = userEvent.setup();
    const restoredPath = `${ORG_ID}/2026-04-10/restored-draft.webp`;

    vi.spyOn(offlineQueue, 'loadActivityDraft').mockResolvedValueOnce({
      draftKey: 'act-draft:user-op:new',
      ownerUserId: 'user-op',
      savedAt: '2026-04-10T09:00:00Z',
      newLogId: 'draft-log-1',
      activityType: 'pump_monitoring',
      leadOpId: 'op-1',
      crewOpIds: [],
      shiftTypeId: 'shift-day',
      areaCodeId: 'area-pl',
      siteOrWell: 'Well 1',
      blockLot: '',
      startedHHMM: '',
      completedHHMM: '09:00',
      notes: 'Draft note',
      gpsLat: null,
      gpsLng: null,
      gpsAccuracyM: null,
      gpsSource: null,
      photos: [{ url: buildActivityPhotoUrl(restoredPath), storagePath: restoredPath }],
      details: INITIAL_ACTIVITY_DETAIL_FIELDS,
      joTatJustification: '',
      isSample: false,
    });

    render(
      <>
        <DialogA11y />
        <ActivityLoggerModal {...BASE_PROPS} onClose={vi.fn()} onSaved={vi.fn()} />
      </>,
    );

    const startFreshBtn = await screen.findByRole('button', { name: 'Start Fresh' });
    await user.click(startFreshBtn);

    await waitFor(() => {
      expect(storageRemoveMock).toHaveBeenCalledWith([restoredPath]);
    });
  });
});
