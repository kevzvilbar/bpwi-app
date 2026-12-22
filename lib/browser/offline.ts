import { browserOperation } from './operation';
import * as api from '@/lib/offline-queue';
import * as snapshot from '@/lib/field-snapshot-api';

export const flushAllOfflineWork = browserOperation(() => api.flushAllOfflineWork);
export const retrySingleOfflineActivity = browserOperation(() => api.retrySingleOfflineActivity);
export const retrySingleOfflineMutation = browserOperation(() => api.retrySingleOfflineMutation);
export const retrySingleOfflineReport = browserOperation(() => api.retrySingleOfflineReport);
export const fetchAndPersistFieldSnapshot = browserOperation(() => snapshot.fetchAndPersistFieldSnapshot);
