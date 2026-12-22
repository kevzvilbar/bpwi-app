import * as api from '@/lib/pavia-plant-api';
import { browserQuery } from './operation';

export const clearLegacyPaviaMaterialOverrides = browserQuery(() => api.clearLegacyPaviaMaterialOverrides);
export const deletePaviaCostRate = browserQuery(() => api.deletePaviaCostRate);
export const fetchPaviaPlantTabData = browserQuery(() => api.fetchPaviaPlantTabData);
export const savePaviaDailyReading = browserQuery(() => api.savePaviaDailyReading);
export const savePaviaPlantConfig = browserQuery(() => api.savePaviaPlantConfig);
export const uploadPaviaMeterPhoto = browserQuery(() => api.uploadPaviaMeterPhoto);
export const upsertPaviaCostRate = browserQuery(() => api.upsertPaviaCostRate);
export const verifyPaviaDailyReading = browserQuery(() => api.verifyPaviaDailyReading);
