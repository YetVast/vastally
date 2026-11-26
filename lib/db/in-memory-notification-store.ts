import { AdminNotification, UserNotification } from "@/types/notification";
import { INotificationStore } from "./notification-types";

export class InMemoryNotificationStore implements INotificationStore {
  private notifications = new Map<string, AdminNotification>();
  private userNotifications = new Map<string, UserNotification>();

  async saveNotification(notification: AdminNotification): Promise<void> {
    this.notifications.set(notification.id, JSON.parse(JSON.stringify(notification)));
  }

  async listNotifications(limit = 50): Promise<AdminNotification[]> {
    const all = Array.from(this.notifications.values());
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return JSON.parse(JSON.stringify(all.slice(0, limit)));
  }

  async markAsRead(notificationId: string): Promise<void> {
    const existing = this.notifications.get(notificationId);
    if (existing) {
      existing.isRead = true;
    }
  }

  async hasNotificationForSubmission(submissionId: string): Promise<boolean> {
    for (const notif of Array.from(this.notifications.values())) {
      if (notif.submissionId === submissionId) {
        return true;
      }
    }
    return false;
  }

  async saveUserNotification(notification: UserNotification): Promise<void> {
    this.userNotifications.set(notification.id, JSON.parse(JSON.stringify(notification)));
  }

  async listUserNotifications(userId: string, limit = 50): Promise<UserNotification[]> {
    const all = Array.from(this.userNotifications.values()).filter(
      (n) => n.userId === userId
    );
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return JSON.parse(JSON.stringify(all.slice(0, limit)));
  }

  async markUserNotificationAsRead(userId: string, notificationId: string): Promise<void> {
    const existing = this.userNotifications.get(notificationId);
    if (existing && existing.userId === userId) {
      existing.isRead = true;
    }
  }

  async clearAll(): Promise<void> {
    this.notifications.clear();
    this.userNotifications.clear();
  }
}

