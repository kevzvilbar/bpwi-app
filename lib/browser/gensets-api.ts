import * as api from '@/lib/gensets-api';
import { browserQuery } from './operation';

export const createGenset = browserQuery(() => api.createGenset);
export const deleteGenset = browserQuery(() => api.deleteGenset);
export const fetchGensetHistory = browserQuery(() => api.fetchGensetHistory);
export const saveGensetEdit = browserQuery(() => api.saveGensetEdit);
export const swapGensetsRpc = browserQuery(() => api.swapGensetsRpc);
