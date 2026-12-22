import { browserOperation } from './operation';
import * as api from '@/lib/activity-verification-api';

export const updateActivitiesVerification = browserOperation(() => api.updateActivitiesVerification);
export const updateActivityVerification = browserOperation(() => api.updateActivityVerification);
