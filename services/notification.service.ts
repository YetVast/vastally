import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { assertAdmin, assertAuthenticated } from "@/lib/auth/rbac";
import { DEFAULT_LEGACY_UNIT_ID } from "@/lib/vmv/slug";
import { AdminNotification, UserNotification } from "@/types/notification";
import { DocumentSubmissionRecord } from "@/types/submission";
import { SeekerSubmissionRecord } from "@/types/seeker";
import { VastSessionUser } from "@/types/user";
import { UnitRecord } from "@/types/vmv";
import { generateUUID } from "@/lib/utils/uuid";

export class NotificationService {
  private getStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).notifications;
  }

  /**
   * Generates a single UnitAdmin notification for a newly submitted biodata.
   */
  async createAdminNotification(
    submission: DocumentSubmissionRecord,
    unit?: (UnitDataScope & { slug?: string }) | UnitRecord | null
  ): Promise<AdminNotification | null> {
    const store = this.getStore(unit);
    const alreadyNotified = await store.hasNotificationForSubmission(submission.submissionId);
    if (alreadyNotified) {
      return null;
    }

    const baseAdminPath =
      unit && "slug" in unit && unit.slug && unit.unitId !== DEFAULT_LEGACY_UNIT_ID
        ? `/${unit.slug}/admin`
        : "/adminDahsboard";

    const notification: AdminNotification = {
      id: generateUUID(),
      submissionId: submission.submissionId,
      subjectName: submission.biodata.fullName,
      submittingUserId: submission.userId,
      submittingUserDisplay: submission.userDisplayName || submission.userId,
      submissionDate: submission.submittedAt,
      isRead: false,
      createdAt: new Date().toISOString(),
      navLink: `${baseAdminPath}?tab=submissions&review=${submission.submissionId}`,
    };

    await store.saveNotification(notification);
    return notification;
  }

  /**
   * Lists UnitAdmin notifications for the unit.
   */
  async listAdminNotifications(
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<AdminNotification[]> {
    assertAdmin(user);
    return this.getStore(unit).listNotifications();
  }

  /**
   * Marks a UnitAdmin notification as read.
   */
  async markNotificationAsRead(
    user: VastSessionUser,
    notificationId: string,
    unit?: UnitDataScope | null
  ): Promise<void> {
    assertAdmin(user);
    await this.getStore(unit).markAsRead(notificationId);
  }

  /**
   * Creates a notification for a seeker when their submission status changes.
   */
  async createUserNotification(
    input: {
      userId: string;
      submissionId: string;
      title: string;
      message: string;
      status: "APPROVED" | "REJECTED";
      remarks?: string;
      profileId?: string;
    },
    unit?: UnitDataScope | null
  ): Promise<UserNotification> {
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

    await this.getStore(unit).saveUserNotification(notification);
    return notification;
  }

  /**
   * Lists notifications for the authenticated user inside the unit.
   */
  async listUserNotifications(
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<UserNotification[]> {
    assertAuthenticated(user);
    return this.getStore(unit).listUserNotifications(user.yvUserId);
  }

  /**
   * Marks a user notification as read.
   */
  async markUserNotificationAsRead(
    user: VastSessionUser,
    notificationId: string,
    unit?: UnitDataScope | null
  ): Promise<void> {
    assertAuthenticated(user);
    await this.getStore(unit).markUserNotificationAsRead(user.yvUserId, notificationId);
  }

  /**
   * Creates a UnitAdmin notification for a new seeker biodata submission.
   */
  async createSeekerAdminNotification(
    submission: SeekerSubmissionRecord,
    unit?: (UnitDataScope & { slug?: string }) | UnitRecord | null
  ): Promise<AdminNotification | null> {
    const store = this.getStore(unit);
    const alreadyNotified = await store.hasNotificationForSubmission(submission.submissionId);
    if (alreadyNotified) return null;

    const baseAdminPath =
      unit && "slug" in unit && unit.slug && unit.unitId !== DEFAULT_LEGACY_UNIT_ID
        ? `/${unit.slug}/admin`
        : "/adminDahsboard";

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
      navLink: `${baseAdminPath}?tab=seeker-submissions&review=${submission.submissionId}`,
    };

    await store.saveNotification(notification);
    return notification;
  }
}

export const notificationService = new NotificationService();
