import { assertAdmin, assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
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
  SeekerProfileType,
  SeekerRecord,
} from "@/types/seeker";
import {
  isGenderEntry,
  isProfileTypeEntry,
  normalizeProfileTypeValue,
} from "@/lib/seeker/terminology";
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
  private getStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).seekers;
  }

  /**
   * Shared add-profile creation for UnitAdmin and Seeker roles within an active unit.
   * Role and ownership are derived strictly from the server-verified session.
   */
  async createSeeker(
    user: VastSessionUser,
    input: Partial<CreateSeekerRecordInput>,
    options?: { referenceDate?: Date; unit?: (UnitDataScope & { slug?: string }) | null }
  ): Promise<SeekerRecord & { deduplicated?: boolean }> {
    assertAuthenticated(user);
    const store = this.getStore(options?.unit);

    const isAdmin = isUnitAdminRole(user.role);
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

    const rawIdem =
      typeof input.idempotencyKey === "string" ? input.idempotencyKey.trim() : "";
    const idempotencyKey =
      rawIdem && /^[a-zA-Z0-9_-]{8,128}$/.test(rawIdem) ? rawIdem : undefined;

    const unitId = options?.unit?.unitId;
    const unitSlug = options?.unit?.slug;

    const result = await store.createSeekerAtomic({
      baseId,
      nameKeyHash: nameKey.nameKeyHash,
      normalizedFirstName: nameKey.normalizedFirstName,
      normalizedSurname: nameKey.normalizedSurname,
      ...(idempotencyKey ? { idempotencyKey } : {}),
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
        ...(unitId ? { unitId } : {}),
        ...(unitSlug ? { unitSlug } : {}),
        ...(idempotencyKey ? { idempotencyKey } : {}),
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
          error: "A profile with this name already exists.",
          existingSeekerId: result.duplicateOfSeekerId,
        });
      }

      const publicCfg = await adminConfigService.getPublicConfig(options?.unit);
      throw new SeekerDuplicateError({
        code: "DUPLICATE_SEEKER_NAME",
        error: "A profile with this name already exists.",
        adminContactPhone: publicCfg.adminContactPhone,
      });
    }

    return result.deduplicated
      ? { ...result.seeker, deduplicated: true }
      : result.seeker;
  }

  /**
   * Retrieves a seeker record for bio-data editing within the active unit.
   */
  async getSeekerForEdit(
    seekerUniqueId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<SeekerRecord> {
    assertAuthenticated(user);
    const store = this.getStore(unit);

    const existing = await store.getSeekerById(seekerUniqueId);
    if (!existing) {
      const err = new Error("Seeker profile not found.") as Error & { status?: number };
      err.status = 404;
      throw err;
    }

    if (unit?.unitId && existing.unitId && existing.unitId !== unit.unitId) {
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
      !isUnitAdminRole(user.role) &&
      !existing.ownerUserId &&
      existing.ownerEmail &&
      user.email &&
      existing.ownerEmail.toLowerCase() === user.email.trim().toLowerCase()
    ) {
      const claimed = await store.claimOwnerUserId(
        seekerUniqueId,
        user.yvUserId,
        user.email.trim().toLowerCase()
      );
      if (claimed) return claimed;
    }

    return existing;
  }

  /**
   * Updates the established StructuredBiodata payload (and optionally the validated
   * Profile Type `BRIDE` | `GROOM`) on a seeker record. Preserves storage ownership,
   * uploaded file metadata, and unit ownership immutably.
   */
  async updateSeekerBiodata(
    seekerUniqueId: string,
    user: VastSessionUser,
    biodata: StructuredBiodata,
    unit?: UnitDataScope | null,
    options?: { profileType?: unknown }
  ): Promise<SeekerRecord> {
    assertAuthenticated(user);
    const store = this.getStore(unit);

    const existing = await this.getSeekerForEdit(seekerUniqueId, user, unit);

    if (!biodata || typeof biodata !== "object") {
      const err = new Error("Invalid biodata payload.") as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    // Server-side validation for Profile Type dropdown
    let nextProfileType: SeekerProfileType = existing.profileType;
    if (options?.profileType !== undefined) {
      const validatedType = normalizeProfileTypeValue(options.profileType);
      if (!validatedType) {
        const err = new Error(
          'Invalid Profile Type. Must be either "BRIDE" or "GROOM".'
        ) as Error & { status?: number };
        err.status = 400;
        throw err;
      }
      nextProfileType = validatedType;
    } else {
      const embeddedTypeEntry = (biodata.candidateDetails || []).find(isProfileTypeEntry);
      if (embeddedTypeEntry && embeddedTypeEntry.value.trim()) {
        const validatedEmbedded = normalizeProfileTypeValue(embeddedTypeEntry.value);
        if (!validatedEmbedded) {
          const err = new Error(
            'Invalid Profile Type. Must be either "Bride" or "Groom".'
          ) as Error & { status?: number };
          err.status = 400;
          throw err;
        }
        nextProfileType = validatedEmbedded;
      }
    }

    const profileMeta = resolveProfileTypeMetadata(nextProfileType);
    const validation = validateBiodata(biodata, { profileType: nextProfileType });
    if (!validation.isValid) {
      const err = new Error(
        validation.errors[0]?.message || "Please resolve validation errors before saving."
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    // Keep candidateDetails Profile Type synchronized and avoid conflicting Gender entries
    const incomingCandidateDetails = biodata.candidateDetails || [];
    let hasProfileTypeRow = false;
    const syncedCandidateDetails = incomingCandidateDetails.map((entry) => {
      if (isProfileTypeEntry(entry)) {
        hasProfileTypeRow = true;
        return { ...entry, value: profileMeta.candidateIdentity };
      }
      if (isGenderEntry(entry)) {
        // Non-destructively keep legacy Gender entry synchronized with authoritative Profile Type
        return { ...entry, value: profileMeta.candidateGenderLabel };
      }
      return entry;
    });

    if (!hasProfileTypeRow) {
      syncedCandidateDetails.unshift({
        id: `profile-type-${existing.seekerUniqueId}`,
        label: "Profile Type",
        value: profileMeta.candidateIdentity,
        sourceOrder: 1,
        sortOrder: 1,
        fieldKind: "text",
      });
    }

    const reindexedCandidateDetails = syncedCandidateDetails.map((entry, idx) => ({
      ...entry,
      sortOrder: idx + 1,
    }));

    const updatedName = biodata.fullName.trim();
    const syncedBiodata: StructuredBiodata = {
      ...biodata,
      fullName: updatedName,
      candidateNameLabel: `${profileMeta.candidateIdentity} Name`,
      candidateDetails: reindexedCandidateDetails,
      personalInfo: {
        ...biodata.personalInfo,
        fullName: updatedName,
      },
    };
    const details = projectDetailsFromBiodata(syncedBiodata);
    const now = new Date().toISOString();

    const updated: SeekerRecord = {
      ...existing,
      name: updatedName,
      fullName: updatedName,
      biodata: syncedBiodata,
      details,
      updatedAt: now,
      seekerUniqueId: existing.seekerUniqueId,
      profileId: existing.profileId,
      profileType: nextProfileType,
      candidateIdentity: profileMeta.candidateIdentity,
      candidateGender: profileMeta.candidateGender,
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
      unitId: existing.unitId,
      unitSlug: existing.unitSlug,
      storageSeekerId: existing.storageSeekerId,
      uploadedFiles: existing.uploadedFiles,
      nextUploadedFileIndex: existing.nextUploadedFileIndex,
      pendingUploadReservations: existing.pendingUploadReservations,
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

    await store.updateSeeker(updated);
    return updated;
  }

  /**
   * UnitAdmin-only: list all active seeker records in the unit.
   */
  async listSeekers(
    adminUser: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<SeekerRecord[]> {
    assertAdmin(adminUser);
    return this.getStore(unit).listSeekers();
  }

  /**
   * Lists seeker records owned by the currently authenticated user in the unit.
   */
  async listOwnSeekers(
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<SeekerRecord[]> {
    assertAuthenticated(user);
    return this.getStore(unit).listSeekersByOwner(user.yvUserId, user.email);
  }
}

export const seekerService = new SeekerService();
