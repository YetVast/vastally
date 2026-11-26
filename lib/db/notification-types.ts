import { AdminNotification } from "@/types/notification";

export interface INotificationStore {
  saveNotification(notification: AdminNotification): Promise<void>;
  listNotifications(limit?: number): Promise<AdminNotification[]>;
  markAsRead(notificationId: string): Promise<void>;
  hasNotificationForSubmission(submissionId: string): Promise<boolean>;
  clearAll?(): Promise<void>;
}
