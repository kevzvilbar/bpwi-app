import * as api from '@/lib/setup-api';
import { browserQuery } from './operation';

export const assignSetupUserToOrgPosition = browserQuery(() => api.assignSetupUserToOrgPosition);
export const createEditGrant = browserQuery(() => api.createEditGrant);
export const deleteHoliday = browserQuery(() => api.deleteHoliday);
export const deleteSetupTableRow = browserQuery(() => api.deleteSetupTableRow);
export const fetchRecentAuditLogs = browserQuery(() => api.fetchRecentAuditLogs);
export const revokeEditGrant = browserQuery(() => api.revokeEditGrant);
export const saveOrgAllowedSignupDomains = browserQuery(() => api.saveOrgAllowedSignupDomains);
export const saveSetupTableRow = browserQuery(() => api.saveSetupTableRow);
export const setDelegatedApprover = browserQuery(() => api.setDelegatedApprover);
export const updateDepartmentHeadContact = browserQuery(() => api.updateDepartmentHeadContact);
export const upsertHoliday = browserQuery(() => api.upsertHoliday);
export const upsertHolidayBatch = browserQuery(() => api.upsertHolidayBatch);
