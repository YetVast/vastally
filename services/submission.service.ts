import { getProfileStore, getSubmissionStore } from "@/lib/db";
import { assertAdmin, assertAuthenticated } from "@/lib/auth/rbac";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { mapBiodataToProfileInput } from "@/lib/document-processing/mapping/schemaMapper";
import { notificationService } from "./notification.service";
import { generateUniqueProfileId } from "@/lib/profile-id/generator";
import {
  CreateSubmissionInput,
  DocumentSubmissionRecord,
  ReviewSubmissionInput,
  SubmissionStatus,
} from "@/types/submission";
import { ProfileDetailItem, ProfileRecord } from "@/types/profile";
import { VastSessionUser } from "@/types/user";
import { generateUUID } from "@/lib/utils/uuid";
import crypto from "crypto";

export class SubmissionService {
  private get submissionStore() {
    return getSubmissionStore();
  }

  private get profileStore() {
    return getProfileStore();
  }

  /**
   * Creates a private document submission with authoritative biodata JSON.
   */
  async createSubmission(
    user: VastSessionUser,
    input: CreateSubmissionInput
  ): Promise<DocumentSubmissionRecord> {
    assertAuthenticated(user);

    // Validate structured biodata invariants
    const validation = validateBiodata(input.biodata);
    if (!validation.isValid) {
      const err = new Error(validation.errors[0]?.message || "Invalid biodata submitted.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    // Match Seeker duplicate pending submission check
    if (user.role === "MATCH_SEEKER") {
      const hasPending = await this.submissionStore.hasActivePendingSubmission(user.yvUserId);
      if (hasPending) {
        const err = new Error("You already have a pending biodata submission under administrative review.");
        (err as unknown as { status: number }).status = 409;
        throw err;
      }
    }

    const now = new Date().toISOString();
    const submissionId = `SUB_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

    const submission: DocumentSubmissionRecord = {
      submissionId,
      userId: user.yvUserId,
      userDisplayName: user.displayName || user.email || user.yvUserId,
      userEmail: user.email || "",
      documentFileName: input.documentFileName,
      documentFileSize: input.documentFileSize,
      documentMimeType: input.documentMimeType,
      documentStoragePath: input.documentStoragePath,
      biodata: input.biodata,
      status: "PENDING_REVIEW",
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    // 1. Persist submission first
    await this.submissionStore.saveSubmission(submission);

    // 2. Generate administrator notification
    try {
      await notificationService.createAdminNotification(submission);
    } catch (notifErr) {
      console.warn("Failed to generate admin notification:", notifErr);
    }

    return submission;
  }

  /**
   * Retrieves a submission by ID with strict ownership/admin access checks.
   */
  async getSubmissionById(submissionId: string, user: VastSessionUser): Promise<DocumentSubmissionRecord> {
    assertAuthenticated(user);

    const submission = await this.submissionStore.getSubmissionById(submissionId);
    if (!submission) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    if (user.role !== "ADMIN" && submission.userId !== user.yvUserId) {
      const err = new Error("Forbidden: You do not have permission to view this submission.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }

    return submission;
  }

  /**
   * Retrieves all submissions for the currently authenticated user.
   */
  async listUserSubmissions(user: VastSessionUser): Promise<DocumentSubmissionRecord[]> {
    assertAuthenticated(user);
    return this.submissionStore.listSubmissionsByUserId(user.yvUserId);
  }

  /**
   * Admin-only: list all submissions across users with optional status filter.
   */
  async listAllSubmissions(
    adminUser: VastSessionUser,
    status?: SubmissionStatus
  ): Promise<DocumentSubmissionRecord[]> {
    assertAdmin(adminUser);
    return this.submissionStore.listAllSubmissions(status);
  }

  /**
   * Admin-only: review, approve, or reject a submission.
   * On approval, securely projects and publishes the profile into the public profile collection.
   */
  async reviewSubmission(
    submissionId: string,
    adminUser: VastSessionUser,
    input: ReviewSubmissionInput
  ): Promise<DocumentSubmissionRecord> {
    assertAdmin(adminUser);

    const submission = await this.submissionStore.getSubmissionById(submissionId);
    if (!submission) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    const now = new Date().toISOString();
    const action = input.action;

    if (action === "APPROVE") {
      // Map biodata to profile input
      const profileInput = mapBiodataToProfileInput(submission.biodata);

      // Check if user already has an active profile
      let profileId = submission.profileId;
      let existingProfile: ProfileRecord | null = null;

      if (profileId) {
        existingProfile = await this.profileStore.getProfileById(profileId);
      } else {
        existingProfile = await this.profileStore.getActiveProfileByUserId(submission.userId);
        if (existingProfile) {
          profileId = existingProfile.profileId;
        }
      }

      if (!profileId) {
        profileId = await generateUniqueProfileId(profileInput.name, (id) =>
          this.profileStore.checkProfileIdExists(id)
        );
      }

      const details: ProfileDetailItem[] = (profileInput.details || []).map((d, idx) => ({
        id: generateUUID(),
        label: d.label,
        value: d.value,
        ...(d.section ? { section: d.section } : {}),
        sortOrder: d.sortOrder ?? idx + 1,
      }));

      const tags = new Set(existingProfile?.tags || []);
      tags.add("Verified by Admin");

      const profileRecord: ProfileRecord = {
        profileId,
        name: profileInput.name,
        details,
        createdBy: submission.userDisplayName,
        createdByUserId: submission.userId,
        creationSource: "MATCH_SEEKER",
        createdAt: existingProfile?.createdAt || now,
        updatedAt: now,
        status: "VERIFIED",
        tags: Array.from(tags),
        moderationHistory: [
          {
            action: "VERIFY",
            actorId: adminUser.yvUserId,
            actorDisplayName: adminUser.displayName || adminUser.email || adminUser.yvUserId,
            timestamp: now,
            fromStatus: existingProfile?.status || "PENDING",
            toStatus: "VERIFIED",
            reason: input.remarks || "Approved via document submission review",
          },
          ...(existingProfile?.moderationHistory || []),
        ],
        isDeleted: false,
      };

      // Save approved public profile
      await this.profileStore.saveProfile(profileRecord);

      // Update submission record
      const updatedSub: DocumentSubmissionRecord = {
        ...submission,
        status: "APPROVED",
        profileId,
        reviewedAt: now,
        reviewedBy: adminUser.displayName || adminUser.email || adminUser.yvUserId,
        reviewRemarks: input.remarks?.trim() || undefined,
        updatedAt: now,
      };

      await this.submissionStore.saveSubmission(updatedSub);

      // Notify submitter of approval
      try {
        await notificationService.createUserNotification({
          userId: submission.userId,
          submissionId: submission.submissionId,
          title: "Biodata Submission Approved",
          message: `Your biodata submission for "${submission.biodata.fullName}" has been verified and published.`,
          status: "APPROVED",
          remarks: input.remarks?.trim(),
          profileId,
        });
      } catch (userNotifErr) {
        console.warn("Failed to generate user approval notification:", userNotifErr);
      }

      return updatedSub;
    } else if (action === "REJECT") {
      const updatedSub: DocumentSubmissionRecord = {
        ...submission,
        status: "REJECTED",
        reviewedAt: now,
        reviewedBy: adminUser.displayName || adminUser.email || adminUser.yvUserId,
        reviewRemarks: input.remarks?.trim() || undefined,
        updatedAt: now,
      };

      await this.submissionStore.saveSubmission(updatedSub);

      // Notify submitter of rejection
      try {
        await notificationService.createUserNotification({
          userId: submission.userId,
          submissionId: submission.submissionId,
          title: "Biodata Submission Needs Attention",
          message: `Your biodata submission for "${submission.biodata.fullName}" could not be approved.${input.remarks ? ` Reason: ${input.remarks}` : ""}`,
          status: "REJECTED",
          remarks: input.remarks?.trim(),
        });
      } catch (userNotifErr) {
        console.warn("Failed to generate user rejection notification:", userNotifErr);
      }

      return updatedSub;
    } else {
      const err = new Error(`Unsupported review action: ${action}`);
      (err as unknown as { status: number }).status = 400;
      throw err;
    }
  }
}

export const submissionService = new SubmissionService();
