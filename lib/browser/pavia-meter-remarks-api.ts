import * as api from '@/lib/pavia-meter-remarks-api';
import { browserOperation } from './operation';

export const confirmPaviaMeterRemark = browserOperation(() => api.confirmPaviaMeterRemark);
export const fetchOpenPlantMeterJobOrders = browserOperation(() => api.fetchOpenPlantMeterJobOrders);
export const fetchPaviaMeterRemarks = browserOperation(() => api.fetchPaviaMeterRemarks);
export const resolvePaviaMeterRemark = browserOperation(() => api.resolvePaviaMeterRemark);
