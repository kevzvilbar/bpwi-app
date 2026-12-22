import { browserOperation } from './operation';
import * as api from '@/lib/activity-logger-submit';
import * as photos from '@/lib/image-compress';

export const persistActivitySubmission = browserOperation(() => api.persistActivitySubmission);
export const uploadPendingActivityPhotos = browserOperation(() => api.uploadPendingActivityPhotos);
export const deleteActivityPhotos = browserOperation(() => photos.deleteActivityPhotos);
export const uploadActivityPhoto = browserOperation(() => photos.uploadActivityPhoto);
