import * as api from '@/lib/field-ops-api';
import { browserQuery } from './operation';

export const approveChangeRequestRpc = browserQuery(() => api.approveChangeRequestRpc);
export const createJobOrderRow = browserQuery(() => api.createJobOrderRow);
export const fetchActiveEditGrant = browserQuery(() => api.fetchActiveEditGrant);
export const fetchActivityPrintSignatures = browserQuery(() => api.fetchActivityPrintSignatures);
export const fetchJobOrderPrintSignatures = browserQuery(() => api.fetchJobOrderPrintSignatures);
export const fetchVerifierProfileLookup = browserQuery(() => api.fetchVerifierProfileLookup);
export const insertShiftHandoverRow = browserQuery(() => api.insertShiftHandoverRow);
export const rejectChangeRequestRpc = browserQuery(() => api.rejectChangeRequestRpc);
export const updateJobOrderDetailsRow = browserQuery(() => api.updateJobOrderDetailsRow);
export const updateJobOrderStatusRow = browserQuery(() => api.updateJobOrderStatusRow);
