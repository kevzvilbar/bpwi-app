import { browserOperation } from './operation';
import * as api from '@/lib/accomplishment-api';

export const ensureAssignmentsAroundDate = browserOperation(() => api.ensureAssignmentsAroundDate);
export const fetchScopedSourcesForWindow = browserOperation(() => api.fetchScopedSourcesForWindow);
export const persistAccomplishmentReport = browserOperation(() => api.persistAccomplishmentReport);
export const persistAccomplishmentReview = browserOperation(() => api.persistAccomplishmentReview);
export const fetchMissingReportSignatures = browserOperation(() => api.fetchMissingReportSignatures);
export const deleteAccomplishmentReport = browserOperation(() => api.deleteAccomplishmentReport);
export const fetchLinkedLogs = browserOperation(() => api.fetchLinkedLogs);
