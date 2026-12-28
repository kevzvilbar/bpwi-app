import * as api from '@/lib/activity-ops-api';
import { browserQuery } from './operation';

export const correctActivityTime = browserQuery(() => api.correctActivityTime);
export const deleteDailyActivityRow = browserQuery(() => api.deleteDailyActivityRow);
export const fetchActivityRevisions = browserQuery(() => api.fetchActivityRevisions);
export const fetchPumpFrequencyActivities = browserQuery(() => api.fetchPumpFrequencyActivities);
export const fetchSampleCleanupHealth = browserQuery(() => api.fetchSampleCleanupHealth);
export const fetchWaterLossActivities = browserQuery(() => api.fetchWaterLossActivities);
export const saveUserSignatureRpc = browserQuery(() => api.saveUserSignatureRpc);
export const updateActivityPhotoHold = browserQuery(() => api.updateActivityPhotoHold);
export const updateMobilePmTaskStatus = browserQuery(() => api.updateMobilePmTaskStatus);
export const updateOrganizationBranding = browserQuery(() => api.updateOrganizationBranding);
