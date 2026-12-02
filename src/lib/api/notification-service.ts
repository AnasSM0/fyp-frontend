import { apiGet, apiPost } from "./client";
import type { AppNotification } from "./types";

export function getNotifications(unreadOnly = false) {
  return apiGet<{ items: AppNotification[]; unread_count: number }>(
    `/api/v1/notifications?unread_only=${unreadOnly}&limit=20`
  );
}

export function getUnreadNotificationCount() {
  return apiGet<{ unread_count: number }>("/api/v1/notifications/unread-count");
}

export function markNotificationRead(id: string) {
  return apiPost<AppNotification>(`/api/v1/notifications/${id}/read`);
}

export function markAllNotificationsRead() {
  return apiPost<{ unread_count: number }>("/api/v1/notifications/read-all");
}
