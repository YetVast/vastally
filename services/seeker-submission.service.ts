import { getSeekerSubmissionStore, getProfileStore } from "@/lib/db";
import { assertAdmin, assertAuthenticated } from "@/lib/auth/rbac";
import { generateUUID } from "@/lib/utils/uuid";
import {
  CandidateGender,
  CreateSeekerSubmissionInput,
  ReviewSeekerSubmissionInput,
  SeekerGender,
  SeekerSubmissionRecord,
  SeekerSubmissionStatus,
} from "@/types/seeker";
import { VastSessionUser } from "@/types/user";
import { notificationService } from "./notification.service";
import { generateUniqueProfileId } from "@/lib/profile-id/generator";
import { ProfileRecord } from "@/types/profile";
import crypto from "crypto";

function deriveGenders(selection: string): {
  seekerGender: SeekerGender;
  lookingFor: CandidateGender;
} {
  if (selection === "LOOKING_FOR_BRIDE") {
    return { seekerGender: "MALE", lookingFor: "FEMALE" };
  }
  return { seekerGender: "FEMALE", lookingFor: "MALE" };
}

export class SeekerSubmissionService {
  private get store() {
    return getSeekerSubmissionStore();
  }

  private get profileStore() {
    return getProfileStore();
  }

  /**
   * Creates a seeker submission profile in Firestore (pre-upload step).
   * Prevents duplicates for the same authenticated user.
   */
  async createSubmission(
    user: VastSessionUser,
    input: CreateSeekerSubmissionInput
  ): Promise<SeekerSubmissionRecord> {
    assertAuthenticated(user);

    const candidateName = input.candidateName?.trim();
    if (!candidateName || candidateName.length < 2) {
      const err = new Error("Candidate name must be at least 2 characters.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }
    if (candidateName.length > 120) {
      const err = new Error("Candidate name must not exceed 120 characters.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    // Only authenticated admins can create isolated test submissions
    const isTest = user.role === "ADMIN" && Boolean(input.isTestSubmission);

    // Prevent duplicate active submissions for real users
    if (!isTest) {
      const existing = await this.store.getActiveSubmissionByUserId(user.yvUserId);
      if (existing) {
        const err = new Error(
          "You already have an active biodata submission. Please wait for review or contact support."
        );
        (err as unknown as { status: number }).status = 409;
        throw err;
      }
    }

    const { seekerGender, lookingFor } = deriveGenders(input.selection);
    const now = new Date().toISOString();
    const submissionId = this.store.generateSubmissionId
      ? this.store.generateSubmissionId()
      : crypto.randomBytes(10).toString("hex");

    const submission: SeekerSubmissionRecord = {
      submissionId,
      uid: user.yvUserId,
      userDisplayName: user.displayName || user.email || user.yvUserId,
      userEmail: user.email || "",
      selection: input.selection,
      seekerGender,
      candidateGender: lookingFor,
      lookingFor,
      candidateName,
      isTestSubmission: isTest,
      profileStatus: "DRAFT",
      documentPaths: [],
      documentCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await this.store.saveSubmission(submission);
    return submission;
  }

  /**
   * Transitions a DRAFT submission to UPLOADING to prevent duplicate concurrent uploads.
   */
  async markUploading(submissionId: string, user: VastSessionUser): Promise<SeekerSubmissionRecord> {
    assertAuthenticated(user);
    const existing = await this.getSubmissionById(submissionId, user);
    if (existing.profileStatus !== "DRAFT") {
      const err = new Error(`Submission is not in DRAFT state (current: ${existing.profileStatus}).`);
      (err as unknown as { status: number }).status = 409;
      throw err;
    }
    const updated: SeekerSubmissionRecord = {
      ...existing,
      profileStatus: "UPLOADING",
      updatedAt: new Date().toISOString(),
    };
    await this.store.saveSubmission(updated);
    return updated;
  }

  /**
   * Reverts an UPLOADING submission back to DRAFT if GitHub upload fails, keeping it recoverable.
   */
  async revertToDraft(submissionId: string, user: VastSessionUser): Promise<void> {
    assertAuthenticated(user);
    const existing = await this.getSubmissionById(submissionId, user);
    if (existing.profileStatus === "UPLOADING") {
      await this.store.saveSubmission({
        ...existing,
        profileStatus: "DRAFT",
        updatedAt: new Date().toISOString(),
      });
    }
  }

  /**
   * Updates a submission with uploaded document metadata and sets status to PENDING_REVIEW.
   * This is called after a successful GitHub upload.
   */
  async finalizeSubmission(
    submissionId: string,
    user: VastSessionUser,
    documentPaths: SeekerSubmissionRecord["documentPaths"],
    githubRepository: SeekerSubmissionRecord["githubRepository"]
  ): Promise<SeekerSubmissionRecord> {
    assertAuthenticated(user);

    const existing = await this.store.getSubmissionById(submissionId);
    if (!existing) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    // Authorization: only owner can finalize their own submission
    if (user.role !== "ADMIN" && existing.uid !== user.yvUserId) {
      const err = new Error("Forbidden.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }

    if (existing.profileStatus !== "DRAFT" && existing.profileStatus !== "UPLOADING") {
      const err = new Error(
        `Cannot finalize submission in status: ${existing.profileStatus}`
      );
      (err as unknown as { status: number }).status = 409;
      throw err;
    }

    if (documentPaths.length === 0 || documentPaths.length > 7) {
      const err = new Error("Submission must include between 1 and 7 documents.");
      (err as unknown as { status: number }).status = 400;
      throw err;
    }

    const now = new Date().toISOString();
    const updated: SeekerSubmissionRecord = {
      ...existing,
      profileStatus: "PENDING_REVIEW",
      documentPaths,
      documentCount: documentPaths.length,
      githubRepository,
      updatedAt: now,
    };

    await this.store.saveSubmission(updated);

    // Notify administrators
    if (!existing.isTestSubmission) {
      try {
        await notificationService.createSeekerAdminNotification(updated);
      } catch (err) {
        console.warn("Failed to generate seeker admin notification:", err);
      }
    }

    return updated;
  }

  /**
   * Get a seeker submission by ID with ownership/admin access check.
   */
  async getSubmissionById(
    submissionId: string,
    user: VastSessionUser
  ): Promise<SeekerSubmissionRecord> {
    assertAuthenticated(user);
    const submission = await this.store.getSubmissionById(submissionId);
    if (!submission) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }
    if (user.role !== "ADMIN" && submission.uid !== user.yvUserId) {
      const err = new Error("Forbidden.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }
    return submission;
  }

  /**
   * Admin-only: list all seeker submissions.
   */
  async listAllSubmissions(
    adminUser: VastSessionUser,
    status?: SeekerSubmissionStatus,
    includeTest?: boolean
  ): Promise<SeekerSubmissionRecord[]> {
    assertAdmin(adminUser);
    return this.store.listAllSubmissions(status, includeTest);
  }

  /**
   * Get the current user's own active submission.
   */
  async getOwnSubmission(user: VastSessionUser): Promise<SeekerSubmissionRecord | null> {
    assertAuthenticated(user);
    return this.store.getActiveSubmissionByUserId(user.yvUserId);
  }

  /**
   * Admin-only: approve or reject a seeker submission.
   * On approval, creates a public ProfileRecord.
   */
  async reviewSubmission(
    submissionId: string,
    adminUser: VastSessionUser,
    input: ReviewSeekerSubmissionInput
  ): Promise<SeekerSubmissionRecord> {
    assertAdmin(adminUser);

    const submission = await this.store.getSubmissionById(submissionId);
    if (!submission) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    // Prevent repeated approval/rejection calls from creating duplicate profiles or inconsistent state
    if (submission.profileStatus !== "PENDING_REVIEW") {
      const err = new Error(
        `Submission cannot be moderated because its status is already ${submission.profileStatus}.`
      );
      (err as unknown as { status: number }).status = 409;
      throw err;
    }

    const now = new Date().toISOString();

    if (input.action === "APPROVE") {
      // Generate or reuse profile ID
      let profileId = submission.profileId;
      if (!profileId) {
        profileId = await generateUniqueProfileId(
          submission.candidateName,
          (id) => this.profileStore.checkProfileIdExists(id)
        );
      }

      const candidateGender = submission.candidateGender || submission.lookingFor;
      const profileRecord: ProfileRecord = {
        profileId,
        name: submission.candidateName,
        details: [
          {
            id: generateUUID(),
            label: "Looking For",
            value: submission.selection === "LOOKING_FOR_BRIDE" ? "Bride" : "Groom",
            section: "candidate",
            sortOrder: 1,
          },
          {
            id: generateUUID(),
            label: "Candidate Gender",
            value: candidateGender === "FEMALE" ? "Female (Bride)" : "Male (Groom)",
            section: "candidate",
            sortOrder: 2,
          },
          {
            id: generateUUID(),
            label: "Seeker Gender",
            value: submission.seekerGender === "MALE" ? "Male (Groom)" : "Female (Bride)",
            section: "candidate",
            sortOrder: 3,
          },
        ],
        createdBy: submission.userDisplayName,
        createdByUserId: submission.uid,
        creationSource: "MATCH_SEEKER",
        createdAt: submission.createdAt,
        updatedAt: now,
        status: "VERIFIED",
        tags: ["Verified by Admin"],
        moderationHistory: [
          {
            action: "VERIFY",
            actorId: adminUser.yvUserId,
            actorDisplayName: adminUser.displayName || adminUser.email || adminUser.yvUserId,
            timestamp: now,
            fromStatus: "PENDING",
            toStatus: "VERIFIED",
            reason: input.remarks || "Approved via seeker biodata submission review",
          },
        ],
        isDeleted: false,
        ...(submission.isTestSubmission ? { isTestProfile: true } : {}),
      };

      await this.profileStore.saveProfile(profileRecord);

      const updated: SeekerSubmissionRecord = {
        ...submission,
        profileStatus: "APPROVED",
        profileId,
        reviewedAt: now,
        reviewedBy: adminUser.displayName || adminUser.email || adminUser.yvUserId,
        reviewRemarks: input.remarks?.trim() || undefined,
        updatedAt: now,
      };

      await this.store.saveSubmission(updated);

      // Notify seeker
      if (!submission.isTestSubmission) {
        try {
          await notificationService.createUserNotification({
            userId: submission.uid,
            submissionId: submission.submissionId,
            title: "Biodata Submission Approved",
            message: `Your biodata submission for "${submission.candidateName}" has been verified and published.`,
            status: "APPROVED",
            remarks: input.remarks?.trim(),
            profileId,
          });
        } catch (err) {
          console.warn("Failed to send seeker approval notification:", err);
        }
      }

      return updated;
    } else if (input.action === "REJECT") {
      const updated: SeekerSubmissionRecord = {
        ...submission,
        profileStatus: "REJECTED",
        reviewedAt: now,
        reviewedBy: adminUser.displayName || adminUser.email || adminUser.yvUserId,
        reviewRemarks: input.remarks?.trim() || undefined,
        updatedAt: now,
      };

      await this.store.saveSubmission(updated);

      if (!submission.isTestSubmission) {
        try {
          await notificationService.createUserNotification({
            userId: submission.uid,
            submissionId: submission.submissionId,
            title: "Biodata Submission Needs Attention",
            message: `Your biodata submission for "${submission.candidateName}" could not be approved.${input.remarks ? ` Reason: ${input.remarks}` : ""}`,
            status: "REJECTED",
            remarks: input.remarks?.trim(),
          });
        } catch (err) {
          console.warn("Failed to send seeker rejection notification:", err);
        }
      }

      return updated;
    } else {
      const err = new Error(`Unsupported review action: ${input.action}`);
      (err as unknown as { status: number }).status = 400;
      throw err;
    }
  }

  /**
   * Admin-only: clean up test submissions and isolated test profiles.
   */
  async cleanupTestSubmissions(adminUser: VastSessionUser): Promise<void> {
    assertAdmin(adminUser);
    if (this.store.deleteTestSubmissions) {
      await this.store.deleteTestSubmissions();
    }
    if (this.profileStore.deleteTestProfiles) {
      await this.profileStore.deleteTestProfiles();
    }
  }
}

export const seekerSubmissionService = new SeekerSubmissionService();
