import * as api from '@/lib/inventory-api';
import { browserQuery } from './operation';

export const deleteManualConsumableMovement = browserQuery(() => api.deleteManualConsumableMovement);
export const fetchConsumableMovementsPage = browserQuery(() => api.fetchConsumableMovementsPage);
export const fetchConsumableSiteBalancesRpc = browserQuery(() => api.fetchConsumableSiteBalancesRpc);
export const insertConsumableMovements = browserQuery(() => api.insertConsumableMovements);
export const saveConsumableItem = browserQuery(() => api.saveConsumableItem);
export const setConsumableItemActive = browserQuery(() => api.setConsumableItemActive);
export const updateManualConsumableMovement = browserQuery(() => api.updateManualConsumableMovement);
