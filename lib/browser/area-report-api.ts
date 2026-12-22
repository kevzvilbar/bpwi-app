import * as api from '@/lib/area-report-api';
import { browserQuery } from './operation';

export const fetchAreaReportBundle = browserQuery(() => api.fetchAreaReportBundle);
