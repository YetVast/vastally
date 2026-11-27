import { getNotificationStore } from "@/lib/db";
import { assertAdmin, assertAuthenticated } from "@/lib/auth/rbac";
import { AdminNotification, UserNotification } from "@/types/notification";
import { DocumentSubmissionRecord } from "@/types/submission";
import { SeekerSubmissionRecord } from "@/types/seeker";
import { VastSessionUser } from "@/types/user";
import { generateUUID } from "@/lib/utils/uuid";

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
      id: generateUUID(),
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
   * Marks an admin notification as read.
   */
  async markNotificationAsRead(user: VastSessionUser, notificationId: string): Promise<void> {
    assertAdmin(user);
    await this.store.markAsRead(notificationId);
  }

  /**
   * Creates a notification for a user when their submission status changes.
   */
  async createUserNotification(input: {
    userId: string;
    submissionId: string;
    title: string;
    message: string;
    status: "APPROVED" | "REJECTED";
    remarks?: string;
    profileId?: string;
  }): Promise<UserNotification> {
    const notification: UserNotification = {
      id: generateUUID(),
      userId: input.userId,
      submissionId: input.submissionId,
      title: input.title,
      message: input.message,
      status: input.status,
      remarks: input.remarks,
      profileId: input.profileId,
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    await this.store.saveUserNotification(notification);
    return notification;
  }

  /**
   * Lists notifications for the authenticated user.
   */
  async listUserNotifications(user: VastSessionUser): Promise<UserNotification[]> {
    assertAuthenticated(user);
    return this.store.listUserNotifications(user.yvUserId);
  }

  /**
   * Marks a user notification as read.
   */
  async markUserNotificationAsRead(user: VastSessionUser, notificationId: string): Promise<void> {
    assertAuthenticated(user);
    await this.store.markUserNotificationAsRead(user.yvUserId, notificationId);
  }

  /**
   * Creates an administrator notification for a new seeker biodata submission.
   */
  async createSeekerAdminNotification(submission: SeekerSubmissionRecord): Promise<AdminNotification | null> {
    const alreadyNotified = await this.store.hasNotificationForSubmission(submission.submissionId);
    if (alreadyNotified) return null;

    const notification: AdminNotification = {
      id: generateUUID(),
      submissionId: submission.submissionId,
      subjectName: submission.candidateName,
      submittingUserId: submission.uid,
      submittingUserDisplay: submission.userDisplayName || submission.uid,
      submissionDate: submission.updatedAt,
      preference:
        submission.selection === "LOOKING_FOR_BRIDE"
          ? "Looking for Bride"
          : "Looking for Groom",
      isRead: false,
      createdAt: new Date().toISOString(),
      navLink: `/adminDahsboard?tab=seeker-submissions&review=${submission.submissionId}`,
    };

    await this.store.saveNotification(notification);
    return notification;
  }
}

export const notificationService = new NotificationService();
