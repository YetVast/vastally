import { assertAdmin, assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane, getVmvSeekerStore, isVmvSeekerPersistenceConfigured, type UnitDataScope } from "@/lib/db";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import { formatBirthDateTimeDisplay } from "@/lib/seeker/match-filters";
import { resolveEffectivePrimaryProfileId } from "@/lib/seeker/primary-profile";
import {
  buildInitialSeekerBiodata,
  buildNormalizedSeekerNameKey,
  canUserAccessSeeker,
  generateSeekerBaseId,
  getBirthDateBounds,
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

function isBirthFieldLabel(label: string): boolean {
  const norm = label.trim().toLowerCase();
  return (
    norm === "date of birth" ||
    norm === "birth time" ||
    norm === "date & time of birth" ||
    norm === "date and time of birth"
  );
}

function validateStructuredBirthDateTime(
  rawDob: string,
  rawTob: string
): { dateOfBirth: string; timeOfBirth: string; birthTime12h: string } {
  const dob = rawDob.trim();
  const tob = rawTob.trim();
  const bounds = getBirthDateBounds();

  const dobMatch = dob.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dobMatch) {
    const err = new Error("Please enter a valid date of birth (YYYY-MM-DD).") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const year = parseInt(dobMatch[1], 10);
  const month = parseInt(dobMatch[2], 10);
  const day = parseInt(dobMatch[3], 10);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    const err = new Error("Please enter a valid calendar date of birth.") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  if (dob < bounds.minDate) {
    const err = new Error("Date of birth cannot be earlier than August 15, 1947.") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  if (dob > bounds.maxDate) {
    const err = new Error(`Date of birth cannot be later than January 1, ${bounds.maxYear}.`) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(tob)) {
    const err = new Error("Please enter a valid time of birth (HH:MM).") as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  if (dob === bounds.minDate && tob < bounds.minTimeOnMinDate) {
    const err = new Error(
      "On August 15, 1947, time of birth cannot be earlier than 10:43 PM."
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  return {
    dateOfBirth: dob,
    timeOfBirth: tob,
    birthTime12h: format24HourTo12Hour(tob),
  };
}

export class SeekerService {
  private getStore(unit?: UnitDataScope | null) {
    return getUnitDataPlane(unit).seekers;
  }

  private async reconcilePrimaryAfterMutation(params: {
    user: VastSessionUser;
    unit?: UnitDataScope | null;
    previousProfileId?: string | null;
  }): Promise<string | null> {
    const unitId = params.unit?.unitId;
    if (!unitId || isUnitAdminRole(params.user.role) || !isVmvSeekerPersistenceConfigured()) {
      return null;
    }

    try {
      const vmvSeekerStore = getVmvSeekerStore();
      const registration = await vmvSeekerStore.getSeekerByUserAndUnit(
        params.user.yvUserId,
        unitId
      );
      if (!registration || registration.status !== "ACTIVE") {
        return null;
      }

      const owned = await this.getStore(params.unit).listSeekersByOwner(
        params.user.yvUserId,
        params.user.email
      );
      const { primaryProfileId, needsPersistenceSync } = resolveEffectivePrimaryProfileId(
        owned,
        registration.primaryProfileId ?? null
      );

      if (needsPersistenceSync) {
        const res = await vmvSeekerStore.setPrimaryProfileInUnitAtomic({
          seekerId: registration.seekerId,
          unitId,
          yvUserId: params.user.yvUserId,
          primaryProfileId,
          onlyIfCurrentMatches: registration.primaryProfileId ?? null,
          now: new Date(),
        });
        if (res.ok) {
          return res.seeker.primaryProfileId ?? primaryProfileId;
        }
      }
      return registration.primaryProfileId ?? primaryProfileId;
    } catch {
      return null;
    }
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

    if (!isAdmin && unitId) {
      await this.reconcilePrimaryAfterMutation({
        user,
        unit: options?.unit,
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
   * Profile Type `BRIDE` | `GROOM` and combined `Date & Time of Birth` structured values)
   * on a seeker record. Preserves immutable profile ID, storage ownership, uploaded files,
   * and unit ownership.
   */
  async updateSeekerBiodata(
    seekerUniqueId: string,
    user: VastSessionUser,
    biodata: StructuredBiodata,
    unit?: UnitDataScope | null,
    options?: {
      profileType?: unknown;
      dateOfBirth?: unknown;
      timeOfBirth?: unknown;
    }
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

    // Structured Date & Time of Birth validation (supports explicit fields or embedded combined entry)
    const incomingCandidateDetails = biodata.candidateDetails || [];
    const combinedBirthEntry = incomingCandidateDetails.find(
      (entry) =>
        entry.label.trim().toLowerCase() === "date & time of birth" ||
        entry.label.trim().toLowerCase() === "date and time of birth"
    );
    const legacyDobEntry = incomingCandidateDetails.find(
      (entry) => entry.label.trim().toLowerCase() === "date of birth"
    );
    const legacyTobEntry = incomingCandidateDetails.find(
      (entry) => entry.label.trim().toLowerCase() === "birth time"
    );

    const candidateDob =
      typeof options?.dateOfBirth === "string"
        ? options.dateOfBirth
        : combinedBirthEntry?.dateValue || legacyDobEntry?.dateValue || existing.dateOfBirth;
    const candidateTob =
      typeof options?.timeOfBirth === "string"
        ? options.timeOfBirth
        : combinedBirthEntry?.timeValue || legacyTobEntry?.timeValue || existing.timeOfBirth;

    const validatedBirth = validateStructuredBirthDateTime(candidateDob, candidateTob);
    const formattedBirth = formatBirthDateTimeDisplay(
      validatedBirth.dateOfBirth,
      validatedBirth.timeOfBirth
    );

    const profileMeta = resolveProfileTypeMetadata(nextProfileType);
    const validation = validateBiodata(biodata, { profileType: nextProfileType });
    if (!validation.isValid) {
      const err = new Error(
        validation.errors[0]?.message || "Please resolve validation errors before saving."
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
    }

    // Keep candidateDetails fixed entries synchronized without duplicate legacy date/time rows
    const customCandidateDetails = incomingCandidateDetails
      .filter((entry) => !isProfileTypeEntry(entry) && !isBirthFieldLabel(entry.label))
      .map((entry) =>
        isGenderEntry(entry)
          ? { ...entry, value: profileMeta.candidateGenderLabel }
          : entry
      );

    const reindexedCandidateDetails = [
      {
        id: `profile-type-${existing.seekerUniqueId}`,
        label: "Profile Type",
        value: profileMeta.candidateIdentity,
        sourceOrder: 1,
        sortOrder: 1,
        fieldKind: "text" as const,
      },
      {
        id: `birth-datetime-${existing.seekerUniqueId}`,
        label: "Date & Time of Birth",
        value: formattedBirth,
        sourceOrder: 2,
        sortOrder: 2,
        fieldKind: "date_time" as const,
        dateValue: validatedBirth.dateOfBirth,
        timeValue: validatedBirth.timeOfBirth,
      },
      ...customCandidateDetails.map((entry, idx) => ({
        ...entry,
        sortOrder: idx + 3,
      })),
    ];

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
      dateOfBirth: validatedBirth.dateOfBirth,
      timeOfBirth: validatedBirth.timeOfBirth,
      birthTime12h: validatedBirth.birthTime12h,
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
   * Soft-deletes a candidate profile owned by the caller (or UnitAdmin) and safely
   * replaces the account's `primaryProfileId` if the deleted profile was primary.
   * Never modifies existing Alliance records or their candidate profile IDs.
   */
  async softDeleteSeeker(
    seekerUniqueId: string,
    user: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<{ deleted: true; replacementPrimaryProfileId: string | null }> {
    assertAuthenticated(user);
    const store = this.getStore(unit);
    const existing = await this.getSeekerForEdit(seekerUniqueId, user, unit);
    const now = new Date().toISOString();

    await store.updateSeeker({
      ...existing,
      isDeleted: true,
      deletedAt: now,
      deletedBy: user.yvUserId,
      updatedAt: now,
    });

    const ownerUserId = existing.ownerUserId;
    const ownerEmail = existing.ownerEmail;
    let replacementPrimaryProfileId: string | null = null;
    if (ownerUserId && unit?.unitId && isVmvSeekerPersistenceConfigured()) {
      try {
        const vmvSeekerStore = getVmvSeekerStore();
        const reg = await vmvSeekerStore.getSeekerByUserAndUnit(ownerUserId, unit.unitId);
        if (reg && reg.status === "ACTIVE") {
          const remaining = await store.listSeekersByOwner(ownerUserId, ownerEmail);
          const { primaryProfileId, needsPersistenceSync } = resolveEffectivePrimaryProfileId(
            remaining,
            reg.primaryProfileId ?? null
          );
          replacementPrimaryProfileId = primaryProfileId;
          if (needsPersistenceSync || reg.primaryProfileId === seekerUniqueId) {
            await vmvSeekerStore.setPrimaryProfileInUnitAtomic({
              seekerId: reg.seekerId,
              unitId: unit.unitId,
              yvUserId: ownerUserId,
              primaryProfileId,
              onlyIfCurrentMatches: reg.primaryProfileId ?? null,
              now: new Date(),
            });
          }
        }
      } catch {
        // Non-fatal fallback; reconciliation also runs lazily on reads
      }
    }

    return { deleted: true, replacementPrimaryProfileId };
  }

  /**
   * Deactivates (`IGNORED`) or reactivates (`PENDING` for owners, `VERIFIED`/`PENDING` for UnitAdmin)
   * a candidate profile and safely replaces `primaryProfileId` if the primary profile was deactivated.
   */
  async updateSeekerStatus(
    seekerUniqueId: string,
    user: VastSessionUser,
    nextStatus: "PENDING" | "VERIFIED" | "IGNORED",
    unit?: UnitDataScope | null
  ): Promise<{ seeker: SeekerRecord; primaryProfileId: string | null }> {
    assertAuthenticated(user);
    const store = this.getStore(unit);
    const existing = await this.getSeekerForEdit(seekerUniqueId, user, unit);

    if (nextStatus === "VERIFIED" && !isUnitAdminRole(user.role)) {
      const err = new Error("Only UnitAdmins may mark a profile as verified.") as Error & {
        status?: number;
      };
      err.status = 403;
      throw err;
    }

    const updated: SeekerRecord = {
      ...existing,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    await store.updateSeeker(updated);

    let primaryProfileId: string | null = null;
    if (existing.ownerUserId && unit?.unitId && isVmvSeekerPersistenceConfigured()) {
      try {
        const vmvSeekerStore = getVmvSeekerStore();
        const reg = await vmvSeekerStore.getSeekerByUserAndUnit(
          existing.ownerUserId,
          unit.unitId
        );
        if (reg && reg.status === "ACTIVE") {
          const owned = await store.listSeekersByOwner(
            existing.ownerUserId,
            existing.ownerEmail
          );
          const reconciled = resolveEffectivePrimaryProfileId(
            owned,
            reg.primaryProfileId ?? null
          );
          primaryProfileId = reconciled.primaryProfileId;
          if (reconciled.needsPersistenceSync) {
            await vmvSeekerStore.setPrimaryProfileInUnitAtomic({
              seekerId: reg.seekerId,
              unitId: unit.unitId,
              yvUserId: existing.ownerUserId,
              primaryProfileId: reconciled.primaryProfileId,
              onlyIfCurrentMatches: reg.primaryProfileId ?? null,
              now: new Date(),
            });
          }
        }
      } catch {
        // Non-fatal fallback
      }
    }

    return { seeker: updated, primaryProfileId };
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
