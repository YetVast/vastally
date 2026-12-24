import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { assertAdmin, assertAuthenticated, isSeekerRole, isUnitAdminRole } from "@/lib/auth/rbac";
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
  private getSubmissionStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).submissions;
  }

  private getProfileStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).profiles;
  }

  /**
   * Creates a private document submission with authoritative biodata JSON.
   */
  async createSubmission(
    user: VastSessionUser,
    input: CreateSubmissionInput,
    unit?: UnitDataScope | null
  ): Promise<DocumentSubmissionRecord> {
    assertAuthenticated(user);
    const submissionStore = this.getSubmissionStore(unit);

    const validation = validateBiodata(input.biodata);
    if (!validation.isValid) {
      const err = new Error(validation.errors[0]?.message || "Invalid biodata submitted.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    if (isSeekerRole(user.role)) {
      const hasPending = await submissionStore.hasActivePendingSubmission(user.yvUserId);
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
      status: "NOT_VERIFIED",
      submittedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    await submissionStore.saveSubmission(submission);

    try {
      await notificationService.createAdminNotification(submission, unit);
    } catch (notifErr) {
      console.warn("Failed to generate admin notification:", notifErr);
    }

    return submission;
  }

  /**
   * Retrieves a submission by ID with strict ownership/UnitAdmin access checks.
   */
  async getSubmissionById(
    submissionId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<DocumentSubmissionRecord> {
    assertAuthenticated(user);

    const submission = await this.getSubmissionStore(unit).getSubmissionById(submissionId);
    if (!submission) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    if (!isUnitAdminRole(user.role) && submission.userId !== user.yvUserId) {
      const err = new Error("Forbidden: You do not have permission to view this submission.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }

    return submission;
  }

  /**
   * Retrieves all submissions for the currently authenticated user in the active unit.
   */
  async listUserSubmissions(
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<DocumentSubmissionRecord[]> {
    assertAuthenticated(user);
    return this.getSubmissionStore(unit).listSubmissionsByUserId(user.yvUserId);
  }

  /**
   * UnitAdmin-only: list all submissions across users in the unit.
   */
  async listAllSubmissions(
    adminUser: VastSessionUser,
    status?: SubmissionStatus,
    unit?: UnitDataScope | null
  ): Promise<DocumentSubmissionRecord[]> {
    assertAdmin(adminUser);
    return this.getSubmissionStore(unit).listAllSubmissions(status);
  }

  /**
   * UnitAdmin-only: review, approve, or reject a submission.
   */
  async reviewSubmission(
    submissionId: string,
    adminUser: VastSessionUser,
    input: ReviewSubmissionInput,
    unit?: UnitDataScope | null
  ): Promise<DocumentSubmissionRecord> {
    assertAdmin(adminUser);
    const submissionStore = this.getSubmissionStore(unit);
    const profileStore = this.getProfileStore(unit);

    const submission = await submissionStore.getSubmissionById(submissionId);
    if (!submission) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    const now = new Date().toISOString();
    const action = input.action;

    if (action === "APPROVE") {
      const profileInput = mapBiodataToProfileInput(submission.biodata);

      let profileId = submission.profileId;
      let existingProfile: ProfileRecord | null = null;

      if (profileId) {
        existingProfile = await profileStore.getProfileById(profileId);
      } else {
        existingProfile = await profileStore.getActiveProfileByUserId(submission.userId);
        if (existingProfile) {
          profileId = existingProfile.profileId;
        }
      }

      if (!profileId) {
        profileId = await generateUniqueProfileId(profileInput.name, (id) =>
          profileStore.checkProfileIdExists(id)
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
            fromStatus: existingProfile?.status || "NOT_VERIFIED",
            toStatus: "VERIFIED",
            reason: input.remarks || "Approved via document submission review",
          },
          ...(existingProfile?.moderationHistory || []),
        ],
        isDeleted: false,
      };

      await profileStore.saveProfile(profileRecord);

      const updatedSub: DocumentSubmissionRecord = {
        ...submission,
        status: "APPROVED",
        profileId,
        reviewedAt: now,
        reviewedBy: adminUser.displayName || adminUser.email || adminUser.yvUserId,
        reviewRemarks: input.remarks?.trim() || undefined,
        updatedAt: now,
      };

      await submissionStore.saveSubmission(updatedSub);

      try {
        await notificationService.createUserNotification(
          {
            userId: submission.userId,
            submissionId: submission.submissionId,
            title: "Biodata Submission Approved",
            message: `Your biodata submission for "${submission.biodata.fullName}" has been verified and published.`,
            status: "APPROVED",
            remarks: input.remarks?.trim(),
            profileId,
          },
          unit
        );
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

      await submissionStore.saveSubmission(updatedSub);

      try {
        await notificationService.createUserNotification(
          {
            userId: submission.userId,
            submissionId: submission.submissionId,
            title: "Biodata Submission Needs Attention",
            message: `Your biodata submission for "${submission.biodata.fullName}" could not be approved.${input.remarks ? ` Reason: ${input.remarks}` : ""}`,
            status: "REJECTED",
            remarks: input.remarks?.trim(),
          },
          unit
        );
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
