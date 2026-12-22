import * as api from '@/lib/pm-manual-link-api';
import { browserQuery } from './operation';

export const fetchPmLinkCandidates = browserQuery(() => api.fetchPmLinkCandidates);
export const linkLogToPmTask = browserQuery(() => api.linkLogToPmTask);
