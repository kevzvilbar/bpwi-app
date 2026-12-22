import * as api from '@/lib/incident-reports-api';
import { browserQuery } from './operation';

export const deleteIncidentReport = browserQuery(() => api.deleteIncidentReport);
export const noteIncidentReport = browserQuery(() => api.noteIncidentReport);
export const removeIncidentPhotos = browserQuery(() => api.removeIncidentPhotos);
export const returnIncidentReport = browserQuery(() => api.returnIncidentReport);
export const saveIncidentReport = browserQuery(() => api.saveIncidentReport);
export const uploadIncidentPhoto = browserQuery(() => api.uploadIncidentPhoto);
