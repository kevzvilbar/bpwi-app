import { supabaseBrowser } from '@/lib/supabase/client';
import { getErrorMessage } from '@/lib/error-utils';
import { selectDeletableActivityPhotoPaths } from '@/lib/activity-media';
import { compressImageFile, deleteActivityPhotos, uploadActivityPhoto } from '@/lib/image-compress';
import { extractOfflineBlobId } from '@/lib/offline-sync-core';
import { deleteActivityDraft, deleteOfflinePhotoBlobs, saveOfflinePhotoBlob } from '@/lib/offline-queue';
import type { ActivityPhotoEntry } from '@/components/ActivityMediaCapture';

export function removeActivityPhotoEntry(
  removed: ActivityPhotoEntry | undefined,
  savedLogStoragePaths: Set<string>,
  objectUrls: Set<string>,
): void {
  if (removed?.preview.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(removed.preview);
    objectUrls.delete(removed.preview);
  }
  const blobId = removed ? extractOfflineBlobId(removed.url) : null;
  if (blobId) {
    void deleteOfflinePhotoBlobs([blobId]);
  }
  const pathsToDelete = removed ? selectDeletableActivityPhotoPaths([removed], savedLogStoragePaths) : [];
  if (pathsToDelete.length > 0) {
    void deleteActivityPhotos(supabaseBrowser(), pathsToDelete);
  }
}

export async function cleanupDraftPhotosAndRecords(
  currentPhotos: ActivityPhotoEntry[],
  savedLogStoragePaths: Set<string>,
  draftKey: string,
): Promise<void> {
  const blobIds = currentPhotos
    .map((ph) => extractOfflineBlobId(ph.url))
    .filter((id): id is string => Boolean(id));
  const pathsToDelete = selectDeletableActivityPhotoPaths(currentPhotos, savedLogStoragePaths);
  await Promise.all([
    draftKey ? deleteActivityDraft(draftKey) : Promise.resolve(),
    blobIds.length > 0 ? deleteOfflinePhotoBlobs(blobIds) : Promise.resolve(),
    pathsToDelete.length > 0 ? deleteActivityPhotos(supabaseBrowser(), pathsToDelete) : Promise.resolve(),
  ]);
}

export type UploadPhotosBatchParams = {
  files: FileList;
  remaining: number;
  orgId: string;
  userId: string;
  isSample: boolean;
  savedLogStoragePaths: Set<string>;
  trackObjectUrl: (blob: Blob) => string;
  isStale: () => boolean;
  onError: (msg: string) => void;
};

export type UploadPhotosBatchResult = {
  aborted: boolean;
  added: ActivityPhotoEntry[];
  totalSaved: number;
};

export async function uploadActivityPhotosBatch(
  params: UploadPhotosBatchParams,
): Promise<UploadPhotosBatchResult> {
  const {
    files,
    remaining,
    orgId,
    userId,
    isSample,
    savedLogStoragePaths,
    trackObjectUrl,
    isStale,
    onError,
  } = params;

  const sb = supabaseBrowser();
  let totalSaved = 0;
  const added: ActivityPhotoEntry[] = [];

  const persistPendingBlob = async (blob: Blob, fallbackDataUrl: string): Promise<ActivityPhotoEntry> => {
    const blobRef = await saveOfflinePhotoBlob(blob, userId);
    if (blobRef) {
      const previewUrl = trackObjectUrl(blob);
      return { url: blobRef, storagePath: null, preview: previewUrl || fallbackDataUrl };
    }
    return { url: fallbackDataUrl, storagePath: null, preview: fallbackDataUrl };
  };

  const cleanupStaleBatch = async (entries: ActivityPhotoEntry[]) => {
    const staleBlobIds = entries
      .map((ph) => extractOfflineBlobId(ph.url))
      .filter((id): id is string => Boolean(id));
    const stalePaths = selectDeletableActivityPhotoPaths(entries, savedLogStoragePaths);
    await Promise.all([
      staleBlobIds.length > 0 ? deleteOfflinePhotoBlobs(staleBlobIds) : Promise.resolve(),
      stalePaths.length > 0 ? deleteActivityPhotos(sb, stalePaths) : Promise.resolve(),
    ]);
  };

  const count = Math.min(files.length, remaining);
  let aborted = false;
  for (let i = 0; i < count; i++) {
    if (isStale()) {
      aborted = true;
      break;
    }
    const file = files[i];
    try {
      if (navigator.onLine) {
        const res = await uploadActivityPhoto(sb, orgId, file, { sample: isSample });
        if (isStale()) {
          if (res.storagePath) {
            added.push({ url: res.url, storagePath: res.storagePath, preview: res.url });
          }
          aborted = true;
          break;
        }
        if (res.uploadError) {
          onError(`Photo not uploaded yet (${res.uploadError}). It will be uploaded when you submit.`);
          if (res.blob) {
            added.push(await persistPendingBlob(res.blob, res.url));
          } else {
            added.push({ url: res.url, storagePath: res.storagePath, preview: res.url });
          }
        } else {
          added.push({ url: res.url, storagePath: res.storagePath, preview: res.url });
        }
        totalSaved += res.savedBytes;
      } else {
        const compact = await compressImageFile(file, 1024, 0.70);
        if (isStale()) {
          aborted = true;
          break;
        }
        added.push(await persistPendingBlob(compact.blob, compact.dataUrl));
        totalSaved += compact.savedBytes;
      }
    } catch (err: unknown) {
      if (!isStale()) {
        onError(`Photo processing error: ${getErrorMessage(err, 'unknown')}`);
      }
    }
  }

  if (aborted || isStale()) {
    if (added.length > 0) {
      await cleanupStaleBatch(added);
    }
    return { aborted: true, added: [], totalSaved: 0 };
  }

  return { aborted: false, added, totalSaved };
}
