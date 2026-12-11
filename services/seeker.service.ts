import { assertAdmin, assertAuthenticated } from "@/lib/auth/rbac";
import { getSeekerStore } from "@/lib/db";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import {
  buildInitialSeekerBiodata,
  buildNormalizedSeekerNameKey,
  canUserAccessSeeker,
  generateSeekerBaseId,
  projectDetailsFromBiodata,
  resolveProfileTypeMetadata,
  validateAddProfileInput,
} from "@/lib/seeker/profile";
import { adminConfigService } from "@/services/admin-config.service";
import { StructuredBiodata } from "@/types/biodata";
import {
  CreateSeekerRecordInput,
  SeekerDuplicateConflict,
  SeekerRecord,
} from "@/types/seeker";
import { VastSessionUser } from "@/types/user";

export class SeekerDuplicateError extends Error {
  public readonly status = 409;
  public readonly payload: SeekerDuplicateConflict;

  constructor(payload: SeekerDuplicateConflict) {
    super(payload.error);
    this.name = "SeekerDuplicateError";
    this.payload = payload;
  }
}

export class SeekerService {
  private get store() {
    return getSeekerStore();
  }

  /**
   * Shared add-profile creation for both ADMIN and MATCH_SEEKER roles.
   * Role and ownership are derived strictly from the server-verified session.
   */
  async createSeeker(
    user: VastSessionUser,
    input: Partial<CreateSeekerRecordInput>,
    options?: { referenceDate?: Date }
  ): Promise<SeekerRecord> {
    assertAuthenticated(user);

    const isAdmin = user.role === "ADMIN";
    const validation = validateAddProfileInput(input, {
      requireSeekerEmail: isAdmin,
      referenceDate: options?.referenceDate,
    });

    if (!validation.isValid || !validation.data) {
      const firstError =
        Object.values(validation.errors)[0] || "Please correct the highlighted fields.";
      const err = new Error(firstError) as Error & {
        status?: number;
        fieldErrors?: Record<string, string>;
      };
      err.status = 400;
      err.fieldErrors = validation.errors as Record<string, string>;
      throw err;
    }

    const valid = validation.data;
    const nameKey = buildNormalizedSeekerNameKey(valid.firstName, valid.surname);
    const baseId = generateSeekerBaseId(
      valid.firstName,
      valid.surname,
      valid.dateOfBirth,
      valid.timeOfBirth
    );
    const profileMeta = resolveProfileTypeMetadata(valid.profileType);
    const birthTime12h = format24HourTo12Hour(valid.timeOfBirth);
    const now = new Date().toISOString();

    const initialBiodata = buildInitialSeekerBiodata({
      profileType: valid.profileType,
      fullName: valid.fullName,
      dateOfBirth: valid.dateOfBirth,
      timeOfBirth: valid.timeOfBirth,
    });
    const initialDetails = projectDetailsFromBiodata(initialBiodata);

    // Ownership separation:
    // - Admin creating for a seeker: creator = admin session; intended owner = normalized seekerEmail (UID null until linked)
    // - Seeker creating for themselves: ignore any client-supplied email; owner = verified session UID & session email
    const ownerUserId = isAdmin ? null : user.yvUserId;
    const ownerEmail = isAdmin
      ? valid.seekerEmail || null
      : user.email
        ? user.email.trim().toLowerCase()
        : null;

    const createdBy = user.displayName || user.email || user.yvUserId;
    const createdByEmail = user.email ? user.email.trim().toLowerCase() : null;
    const creationSource = isAdmin ? "ADMIN" : "MATCH_SEEKER";
    const tags = isAdmin ? ["Added by Admin"] : [];

    const result = await this.store.createSeekerAtomic({
      baseId,
      nameKeyHash: nameKey.nameKeyHash,
      normalizedFirstName: nameKey.normalizedFirstName,
      normalizedSurname: nameKey.normalizedSurname,
      buildRecord: (seekerUniqueId: string): SeekerRecord => ({
        seekerUniqueId,
        profileId: seekerUniqueId,
        profileType: valid.profileType,
        candidateIdentity: profileMeta.candidateIdentity,
        candidateGender: profileMeta.candidateGender,
        firstName: nameKey.firstName,
        surname: nameKey.surname,
        fullName: nameKey.fullName,
        name: nameKey.fullName,
        normalizedFirstName: nameKey.normalizedFirstName,
        normalizedSurname: nameKey.normalizedSurname,
        normalizedFullName: nameKey.normalizedFullName,
        dateOfBirth: valid.dateOfBirth,
        timeOfBirth: valid.timeOfBirth,
        birthTime12h,
        ownerUserId,
        ownerEmail,
        createdBy,
        createdByUserId: user.yvUserId,
        createdByEmail,
        createdByRole: user.role,
        creationSource,
        createdAt: now,
        updatedAt: now,
        status: "PENDING",
        tags,
        moderationHistory: [],
        details: initialDetails,
        biodata: initialBiodata,
        isDeleted: false,
      }),
    });

    if (!result.created) {
      if (isAdmin) {
        throw new SeekerDuplicateError({
          code: "DUPLICATE_SEEKER_NAME",
          error: "A seeker profile with this name already exists.",
          existingSeekerId: result.duplicateOfSeekerId,
        });
      }

      const publicCfg = await adminConfigService.getPublicConfig();
      throw new SeekerDuplicateError({
        code: "DUPLICATE_SEEKER_NAME",
        error: "A seeker profile with this name already exists.",
        adminContactPhone: publicCfg.adminContactPhone,
      });
    }

    return result.seeker;
  }

  /**
   * Retrieves a seeker record for bio-data editing, strictly enforcing admin or owner access.
   * When a verified seeker accesses an admin-created record matching their session email
   * before an ownerUserId was bound, safely binds ownerUserId atomically.
   */
  async getSeekerForEdit(seekerUniqueId: string, user: VastSessionUser): Promise<SeekerRecord> {
    assertAuthenticated(user);

    const existing = await this.store.getSeekerById(seekerUniqueId);
    if (!existing) {
      const err = new Error("Seeker profile not found.") as Error & { status?: number };
      err.status = 404;
      throw err;
    }

    if (!canUserAccessSeeker(user, existing)) {
      const err = new Error(
        "Forbidden: You do not have permission to access or edit this seeker profile."
      ) as Error & { status?: number };
      err.status = 403;
      throw err;
    }

    if (
      user.role !== "ADMIN" &&
      !existing.ownerUserId &&
      existing.ownerEmail &&
      user.email &&
      existing.ownerEmail.toLowerCase() === user.email.trim().toLowerCase()
    ) {
      const claimed = await this.store.claimOwnerUserId(
        seekerUniqueId,
        user.yvUserId,
        user.email.trim().toLowerCase()
      );
      if (claimed) return claimed;
    }

    return existing;
  }

  /**
   * Updates the established StructuredBiodata payload on a seeker record.
   * Preserves immutable identity, ownership, and creation metadata.
   */
  async updateSeekerBiodata(
    seekerUniqueId: string,
    user: VastSessionUser,
    biodata: StructuredBiodata
  ): Promise<SeekerRecord> {
    assertAuthenticated(user);

    const existing = await this.getSeekerForEdit(seekerUniqueId, user);

    if (!biodata || typeof biodata !== "object") {
      const err = new Error("Invalid biodata payload.") as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    const validation = validateBiodata(biodata);
    if (!validation.isValid) {
      const err = new Error(
        validation.errors[0]?.message || "Please resolve validation errors before saving."
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    const updatedName = biodata.fullName.trim();
    const details = projectDetailsFromBiodata(biodata);
    const now = new Date().toISOString();

    const updated: SeekerRecord = {
      ...existing,
      name: updatedName,
      fullName: updatedName,
      biodata: {
        ...biodata,
        fullName: updatedName,
        personalInfo: {
          ...biodata.personalInfo,
          fullName: updatedName,
        },
      },
      details,
      updatedAt: now,
      // Preserved immutable fields
      seekerUniqueId: existing.seekerUniqueId,
      profileId: existing.profileId,
      profileType: existing.profileType,
      candidateIdentity: existing.candidateIdentity,
      candidateGender: existing.candidateGender,
      firstName: existing.firstName,
      surname: existing.surname,
      normalizedFirstName: existing.normalizedFirstName,
      normalizedSurname: existing.normalizedSurname,
      normalizedFullName: existing.normalizedFullName,
      dateOfBirth: existing.dateOfBirth,
      timeOfBirth: existing.timeOfBirth,
      birthTime12h: existing.birthTime12h,
      ownerUserId: existing.ownerUserId,
      ownerEmail: existing.ownerEmail,
      createdBy: existing.createdBy,
      createdByUserId: existing.createdByUserId,
      createdByEmail: existing.createdByEmail,
      createdByRole: existing.createdByRole,
      creationSource: existing.creationSource,
      createdAt: existing.createdAt,
      status: existing.status,
      tags: existing.tags,
      moderationHistory: existing.moderationHistory,
      isDeleted: false,
    };

    await this.store.updateSeeker(updated);
    return updated;
  }

  /**
   * Admin-only: list all active seeker records.
   */
  async listSeekers(adminUser: VastSessionUser): Promise<SeekerRecord[]> {
    assertAdmin(adminUser);
    return this.store.listSeekers();
  }

  /**
   * Lists seeker records owned by the currently authenticated user.
   */
  async listOwnSeekers(user: VastSessionUser): Promise<SeekerRecord[]> {
    assertAuthenticated(user);
    return this.store.listSeekersByOwner(user.yvUserId, user.email);
  }
}

export const seekerService = new SeekerService();
