import * as api from '@/lib/site-locations-api';
import { browserQuery } from './operation';

export const createPmLocation = browserQuery(() => api.createPmLocation);
export const deletePmLocation = browserQuery(() => api.deletePmLocation);
export const deleteRouteBase = browserQuery(() => api.deleteRouteBase);
export const mergePmLocationRpc = browserQuery(() => api.mergePmLocationRpc);
export const renamePmLocation = browserQuery(() => api.renamePmLocation);
export const saveRouteBase = browserQuery(() => api.saveRouteBase);
export const setPmLocationActive = browserQuery(() => api.setPmLocationActive);
export const setPmLocationMaxGensets = browserQuery(() => api.setPmLocationMaxGensets);
