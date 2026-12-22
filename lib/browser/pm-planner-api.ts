import * as api from '@/lib/pm-planner-api';
import { browserQuery } from './operation';

export const deletePmTaskScope = browserQuery(() => api.deletePmTaskScope);
export const reschedulePmTaskDate = browserQuery(() => api.reschedulePmTaskDate);
export const savePmTaskOrSeries = browserQuery(() => api.savePmTaskOrSeries);
export const updatePmTaskFields = browserQuery(() => api.updatePmTaskFields);
export const upsertPmActivityTypes = browserQuery(() => api.upsertPmActivityTypes);
