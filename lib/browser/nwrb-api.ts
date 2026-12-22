import * as api from '@/lib/nwrb-api';
import { browserQuery } from './operation';

export const deleteNwrbExtraProfile = browserQuery(() => api.deleteNwrbExtraProfile);
export const fetchNwrbYearBundle = browserQuery(() => api.fetchNwrbYearBundle);
export const logNwrbMeterReplacement = browserQuery(() => api.logNwrbMeterReplacement);
export const markNwrbMeterReplacementReported = browserQuery(() => api.markNwrbMeterReplacementReported);
export const saveNwrbExtraProfile = browserQuery(() => api.saveNwrbExtraProfile);
export const saveNwrbSource = browserQuery(() => api.saveNwrbSource);
export const seedNwrbSourcesRpc = browserQuery(() => api.seedNwrbSourcesRpc);
export const upsertNwrbDefaultPermittee = browserQuery(() => api.upsertNwrbDefaultPermittee);
export const upsertNwrbMonthlyReadings = browserQuery(() => api.upsertNwrbMonthlyReadings);
export const upsertNwrbQuarterlySubmission = browserQuery(() => api.upsertNwrbQuarterlySubmission);
