import * as api from '@/lib/notifications-api';
import { browserQuery } from './operation';

export const fetchRecentNotifications = browserQuery(() => api.fetchRecentNotifications);
export const fetchUnreadNotificationsCount = browserQuery(() => api.fetchUnreadNotificationsCount);
export const markNotificationRead = browserQuery(() => api.markNotificationRead);
export const markNotificationsReadBatch = browserQuery(() => api.markNotificationsReadBatch);
export const syncMyAccomplishmentReminders = browserQuery(() => api.syncMyAccomplishmentReminders);
