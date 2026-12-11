import { AdminNotification, UserNotification } from "@/types/notification";
import { INotificationStore } from "./notification-types";

export class InMemoryNotificationStore implements INotificationStore {
  private notifications = new Map<string, AdminNotification>();
  private userNotifications = new Map<string, UserNotification>();

  exportSnapshot(): {
    adminNotifications: Record<string, AdminNotification>;
    userNotifications: Record<string, UserNotification>;
  } {
    return {
      adminNotifications: Object.fromEntries(
        Array.from(this.notifications.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
      userNotifications: Object.fromEntries(
        Array.from(this.userNotifications.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])
      ),
    };
  }

  importSnapshot(data: {
    adminNotifications?: Record<string, AdminNotification>;
    userNotifications?: Record<string, UserNotification>;
  }): void {
    this.notifications.clear();
    this.userNotifications.clear();
    for (const [k, v] of Object.entries(data?.adminNotifications || {})) {
      this.notifications.set(k, JSON.parse(JSON.stringify(v)));
    }
    for (const [k, v] of Object.entries(data?.userNotifications || {})) {
      this.userNotifications.set(k, JSON.parse(JSON.stringify(v)));
    }
  }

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

  async deleteAdminNotificationById(notificationId: string): Promise<void> {
    this.notifications.delete(notificationId);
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

  async deleteUserNotificationById(notificationId: string): Promise<void> {
    this.userNotifications.delete(notificationId);
  }

  async clearAll(): Promise<void> {
    this.notifications.clear();
    this.userNotifications.clear();
  }
}
