import * as api from '@/lib/job-order-bulk-api';
import { browserQuery } from './operation';

export const createJobOrdersBulk = browserQuery(() => api.createJobOrdersBulk);
export const precheckBulkJobOrders = browserQuery(() => api.precheckBulkJobOrders);
