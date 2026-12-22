import * as api from '@/lib/pm-activity-sync-api';
import { browserQuery } from './operation';

export const loadPmChoices = browserQuery(() => api.loadPmChoices);
export const syncPmTasksFromActivityLogs = browserQuery(() => api.syncPmTasksFromActivityLogs);
