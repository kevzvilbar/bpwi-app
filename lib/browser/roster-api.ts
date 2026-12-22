import * as api from '@/lib/roster-api';
import { browserQuery } from './operation';

export const clearRosterDraftItemsForCells = browserQuery(() => api.clearRosterDraftItemsForCells);
export const createDraftChangeRequest = browserQuery(() => api.createDraftChangeRequest);
export const discardChangeRequest = browserQuery(() => api.discardChangeRequest);
export const persistDirectRosterShiftChanges = browserQuery(() => api.persistDirectRosterShiftChanges);
export const persistDirectRosterStandbyChanges = browserQuery(() => api.persistDirectRosterStandbyChanges);
export const replaceRosterProposedDraftItems = browserQuery(() => api.replaceRosterProposedDraftItems);
export const submitChangeRequestRpc = browserQuery(() => api.submitChangeRequestRpc);
