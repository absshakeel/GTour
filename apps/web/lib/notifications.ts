import { API_BASE_URL, apiClient, readToken } from '@gtour/utils';
import type {
  NotificationDto,
  NotificationSummaryResponse,
  NotificationsResponse,
} from '@gtour/utils';

/**
 * Typed client for the notification endpoints.
 *
 * The list and summary calls go through the shared axios instance so they get
 * the bearer token and the centralised error message handling. Only the live
 * stream bypasses it — see {@link notificationStreamUrl}.
 */

export interface NotificationListParams {
  page?: number;
  limit?: number;
  unread?: boolean;
  type?: string;
}

export async function fetchNotifications(
  params: NotificationListParams = {},
): Promise<NotificationsResponse> {
  const { data } = await apiClient.get<NotificationsResponse>('/notifications', {
    params: {
      page: params.page,
      limit: params.limit,
      unread: params.unread ? 'true' : undefined,
      type: params.type,
    },
  });
  return data;
}

export async function fetchNotificationSummary(): Promise<NotificationSummaryResponse> {
  const { data } = await apiClient.get<NotificationSummaryResponse>('/notifications/summary');
  return data;
}

export async function markNotificationRead(id: string): Promise<NotificationDto> {
  const { data } = await apiClient.patch<{ success: boolean; notification: NotificationDto }>(
    `/notifications/${id}/read`,
  );
  return data.notification;
}

export async function markAllNotificationsRead(): Promise<number> {
  const { data } = await apiClient.post<{ success: boolean; updated: number }>(
    '/notifications/read-all',
  );
  return data.updated;
}

/**
 * Absolute URL of the SSE endpoint, with the token in the query string.
 *
 * `EventSource` cannot set an `Authorization` header, so the stream is the one
 * place the bearer token travels as a query parameter. The endpoint accepts
 * either form and the token is short-lived like any other session token; the
 * alternative would be polling, which defeats the point of the stream.
 */
export function notificationStreamUrl(token?: string | null): string | null {
  const resolved = token ?? readToken();
  if (!resolved) return null;
  return `${API_BASE_URL}/notifications/stream?token=${encodeURIComponent(resolved)}`;
}

/** The event names the server sends down the stream. */
export const NOTIFICATION_EVENT = 'notification';
export const NOTIFICATION_READY_EVENT = 'ready';
