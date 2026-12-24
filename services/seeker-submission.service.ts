import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { assertAdmin, assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { isNotVerifiedLikeStatus } from "@/lib/seeker/status";
import { generateUUID } from "@/lib/utils/uuid";
import {
  CreateSeekerSubmissionInput,
  ReviewSeekerSubmissionInput,
  SeekerSubmissionRecord,
  SeekerSubmissionStatus,
} from "@/types/seeker";
import { resolveSeekerCandidateIdentity } from "@/lib/seeker/identity";
import { VastSessionUser } from "@/types/user";
import { notificationService } from "./notification.service";
import { generateUniqueProfileId } from "@/lib/profile-id/generator";
import { ProfileRecord } from "@/types/profile";
import crypto from "crypto";

export class SeekerSubmissionService {
  private getStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).seekerSubmissions;
  }

  private getProfileStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).profiles;
  }

  /**
   * Creates a seeker submission profile in the unit's data plane (pre-upload step).
   */
  async createSubmission(
    user: VastSessionUser,
    input: CreateSeekerSubmissionInput,
    unit?: UnitDataScope | null
  ): Promise<SeekerSubmissionRecord> {
    assertAuthenticated(user);
    const store = this.getStore(unit);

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

    const isTest = isUnitAdminRole(user.role) && Boolean(input.isTestSubmission);

    if (!isTest) {
      const existing = await store.getActiveSubmissionByUserId(user.yvUserId);
      if (existing) {
        const err = new Error(
          "You already have an active biodata submission. Please wait for review or contact support."
        );
        (err as unknown as { status: number }).status = 409;
        throw err;
      }
    }

    const identity = resolveSeekerCandidateIdentity(input.selection);
    const now = new Date().toISOString();
    const submissionId = store.generateSubmissionId
      ? store.generateSubmissionId()
      : crypto.randomBytes(10).toString("hex");

    const submission: SeekerSubmissionRecord = {
      submissionId,
      uid: user.yvUserId,
      userDisplayName: user.displayName || user.email || user.yvUserId,
      userEmail: user.email || "",
      selection: identity.selection,
      seekerGender: identity.seekerGender,
      seekerIdentity: identity.seekerIdentity,
      candidateGender: identity.candidateGender,
      candidateIdentity: identity.candidateIdentity,
      lookingFor: identity.candidateGender,
      candidateName,
      isTestSubmission: isTest,
      profileStatus: "DRAFT",
      documentPaths: [],
      documentCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await store.saveSubmission(submission);
    return submission;
  }

  async markUploading(
    submissionId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<SeekerSubmissionRecord> {
    assertAuthenticated(user);
    const existing = await this.getSubmissionById(submissionId, user, unit);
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
    await this.getStore(unit).saveSubmission(updated);
    return updated;
  }

  async revertToDraft(
    submissionId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<void> {
    assertAuthenticated(user);
    const existing = await this.getSubmissionById(submissionId, user, unit);
    if (existing.profileStatus === "UPLOADING") {
      await this.getStore(unit).saveSubmission({
        ...existing,
        profileStatus: "DRAFT",
        updatedAt: new Date().toISOString(),
      });
    }
  }

  async finalizeSubmission(
    submissionId: string,
    user: VastSessionUser,
    documentPaths: SeekerSubmissionRecord["documentPaths"],
    githubRepository: SeekerSubmissionRecord["githubRepository"],
    unit?: UnitDataScope | null
  ): Promise<SeekerSubmissionRecord> {
    assertAuthenticated(user);
    const store = this.getStore(unit);

    const existing = await store.getSubmissionById(submissionId);
    if (!existing) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    if (!isUnitAdminRole(user.role) && existing.uid !== user.yvUserId) {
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
      profileStatus: "NOT_VERIFIED",
      documentPaths,
      documentCount: documentPaths.length,
      githubRepository,
      updatedAt: now,
    };

    await store.saveSubmission(updated);

    if (!existing.isTestSubmission) {
      try {
        await notificationService.createSeekerAdminNotification(updated, unit);
      } catch (err) {
        console.warn("Failed to generate seeker admin notification:", err);
      }
    }

    return updated;
  }

  async getSubmissionById(
    submissionId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<SeekerSubmissionRecord> {
    assertAuthenticated(user);
    const submission = await this.getStore(unit).getSubmissionById(submissionId);
    if (!submission) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }
    if (!isUnitAdminRole(user.role) && submission.uid !== user.yvUserId) {
      const err = new Error("Forbidden.");
      (err as unknown as { status: number }).status = 403;
      throw err;
    }
    return submission;
  }

  async listAllSubmissions(
    adminUser: VastSessionUser,
    status?: SeekerSubmissionStatus,
    includeTest?: boolean,
    unit?: UnitDataScope | null
  ): Promise<SeekerSubmissionRecord[]> {
    assertAdmin(adminUser);
    return this.getStore(unit).listAllSubmissions(status, includeTest);
  }

  async getOwnSubmission(
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<SeekerSubmissionRecord | null> {
    assertAuthenticated(user);
    return this.getStore(unit).getActiveSubmissionByUserId(user.yvUserId);
  }

  async reviewSubmission(
    submissionId: string,
    adminUser: VastSessionUser,
    input: ReviewSeekerSubmissionInput,
    unit?: UnitDataScope | null
  ): Promise<SeekerSubmissionRecord> {
    assertAdmin(adminUser);
    const store = this.getStore(unit);
    const profileStore = this.getProfileStore(unit);

    const submission = await store.getSubmissionById(submissionId);
    if (!submission) {
      const err = new Error("Submission not found.");
      (err as unknown as { status: number }).status = 404;
      throw err;
    }

    if (!isNotVerifiedLikeStatus(submission.profileStatus)) {
      const err = new Error(
        `Submission cannot be moderated because its status is already ${submission.profileStatus}.`
      );
      (err as unknown as { status: number }).status = 409;
      throw err;
    }

    const now = new Date().toISOString();

    if (input.action === "APPROVE") {
      let profileId = submission.profileId;
      if (!profileId) {
        profileId = await generateUniqueProfileId(
          submission.candidateName,
          (id) => profileStore.checkProfileIdExists(id)
        );
      }

      const identity = resolveSeekerCandidateIdentity(submission.selection);
      const profileRecord: ProfileRecord = {
        profileId,
        name: submission.candidateName,
        details: [
          {
            id: generateUUID(),
            label: "Profile Type",
            value: identity.candidateIdentity,
            section: "candidate",
            sortOrder: 1,
          },
          {
            id: generateUUID(),
            label: "Gender",
            value: identity.candidateGenderLabel,
            section: "candidate",
            sortOrder: 2,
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
            fromStatus: "NOT_VERIFIED",
            toStatus: "VERIFIED",
            reason: input.remarks || "Approved via seeker biodata submission review",
          },
        ],
        isDeleted: false,
        ...(submission.isTestSubmission ? { isTestProfile: true } : {}),
      };

      await profileStore.saveProfile(profileRecord);

      const updated: SeekerSubmissionRecord = {
        ...submission,
        profileStatus: "APPROVED",
        profileId,
        reviewedAt: now,
        reviewedBy: adminUser.displayName || adminUser.email || adminUser.yvUserId,
        reviewRemarks: input.remarks?.trim() || undefined,
        updatedAt: now,
      };

      await store.saveSubmission(updated);

      if (!submission.isTestSubmission) {
        try {
          await notificationService.createUserNotification(
            {
              userId: submission.uid,
              submissionId: submission.submissionId,
              title: "Biodata Submission Approved",
              message: `Your biodata submission for "${submission.candidateName}" has been verified and published.`,
              status: "APPROVED",
              remarks: input.remarks?.trim(),
              profileId,
            },
            unit
          );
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

      await store.saveSubmission(updated);

      if (!submission.isTestSubmission) {
        try {
          await notificationService.createUserNotification(
            {
              userId: submission.uid,
              submissionId: submission.submissionId,
              title: "Biodata Submission Needs Attention",
              message: `Your biodata submission for "${submission.candidateName}" could not be approved.${input.remarks ? ` Reason: ${input.remarks}` : ""}`,
              status: "REJECTED",
              remarks: input.remarks?.trim(),
            },
            unit
          );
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

  async cleanupTestSubmissions(
    adminUser: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<void> {
    assertAdmin(adminUser);
    const store = this.getStore(unit);
    const profileStore = this.getProfileStore(unit);
    if (store.deleteTestSubmissions) {
      await store.deleteTestSubmissions();
    }
    if (profileStore.deleteTestProfiles) {
      await profileStore.deleteTestProfiles();
    }
  }
}

export const seekerSubmissionService = new SeekerSubmissionService();
