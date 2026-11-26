import { getNotificationStore } from "@/lib/db";
import { assertAdmin } from "@/lib/auth/rbac";
import { AdminNotification } from "@/types/notification";
import { DocumentSubmissionRecord } from "@/types/submission";
import { VastSessionUser } from "@/types/user";
import crypto from "crypto";

export class NotificationService {
  private get store() {
    return getNotificationStore();
  }

  /**
   * Generates a single administrator notification for a newly submitted biodata.
   * Prevents duplicates by verifying submissionId existence.
   */
  async createAdminNotification(submission: DocumentSubmissionRecord): Promise<AdminNotification | null> {
    const alreadyNotified = await this.store.hasNotificationForSubmission(submission.submissionId);
    if (alreadyNotified) {
      return null;
    }

    const notification: AdminNotification = {
      id: crypto.randomUUID(),
      submissionId: submission.submissionId,
      subjectName: submission.biodata.fullName,
      submittingUserId: submission.userId,
      submittingUserDisplay: submission.userDisplayName || submission.userId,
      submissionDate: submission.submittedAt,
      isRead: false,
      createdAt: new Date().toISOString(),
      navLink: `/adminDahsboard?tab=submissions&review=${submission.submissionId}`,
    };

    await this.store.saveNotification(notification);
    return notification;
  }

  /**
   * Lists administrative notifications.
   */
  async listAdminNotifications(user: VastSessionUser): Promise<AdminNotification[]> {
    assertAdmin(user);
    return this.store.listNotifications();
  }

  /**
   * Marks a notification as read.
   */
  async markNotificationAsRead(user: VastSessionUser, notificationId: string): Promise<void> {
    assertAdmin(user);
    await this.store.markAsRead(notificationId);
  }
}

export const notificationService = new NotificationService();
