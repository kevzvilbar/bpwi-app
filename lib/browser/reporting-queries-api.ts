import * as api from '@/lib/reporting-queries-api';
import { browserQuery } from './operation';

export const fetchCheckedAccomplishmentReportsForBulkPrint = browserQuery(() => api.fetchCheckedAccomplishmentReportsForBulkPrint);
export const fetchEmployeeAccomplishmentSources = browserQuery(() => api.fetchEmployeeAccomplishmentSources);
export const fetchExistingScheduleAssignmentsForRange = browserQuery(() => api.fetchExistingScheduleAssignmentsForRange);
export const fetchKpiDashboardData = browserQuery(() => api.fetchKpiDashboardData);
export const fetchOperatorAdjacentAssignments = browserQuery(() => api.fetchOperatorAdjacentAssignments);
export const upsertScheduleAssignmentsBatch = browserQuery(() => api.upsertScheduleAssignmentsBatch);
