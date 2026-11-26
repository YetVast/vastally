import { AdminNotification, UserNotification } from "@/types/notification";

export interface INotificationStore {
  // Admin notifications
  saveNotification(notification: AdminNotification): Promise<void>;
  listNotifications(limit?: number): Promise<AdminNotification[]>;
  markAsRead(notificationId: string): Promise<void>;
  hasNotificationForSubmission(submissionId: string): Promise<boolean>;

  // User notifications
  saveUserNotification(notification: UserNotification): Promise<void>;
  listUserNotifications(userId: string, limit?: number): Promise<UserNotification[]>;
  markUserNotificationAsRead(userId: string, notificationId: string): Promise<void>;

  clearAll?(): Promise<void>;
}

