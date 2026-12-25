import { assertAdmin, assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane, getVmvSeekerStore, isVmvSeekerPersistenceConfigured, type UnitDataScope } from "@/lib/db";
import { buildPrivateProfileAllianceId } from "@/lib/db/alliance-helpers";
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
  isDraftSeekerProfile,
  isPrivateSeekerProfile,
  projectDetailsFromBiodata,
  resolveProfileTypeMetadata,
  validateAddProfileInput,
} from "@/lib/seeker/profile";
import { extractNamePartsFromFullName } from "@/lib/seeker/import-helpers";
import { generatePrefixedId } from "@/lib/utils/uuid";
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
    const isPrivateProfile = input.visibility === "PRIVATE";

    if (isPrivateProfile && isAdmin) {
      // Allow only non-admin Seekers to create user-private profiles, OR allow any authenticated account?
      // Prompt: "Any authenticated Seeker must be able to create any number of private profiles."
      // Preserve clean ownership semantics: private profile always binds strictly to creator yvUserId.
    }

    const validation = validateAddProfileInput(input, {
      requireSeekerEmail: isAdmin && !isPrivateProfile,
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

    const ownerUserId = isPrivateProfile ? user.yvUserId : isAdmin ? null : user.yvUserId;
    const ownerEmail = isPrivateProfile
      ? user.email
        ? user.email.trim().toLowerCase()
        : null
      : isAdmin
        ? valid.seekerEmail || null
        : user.email
          ? user.email.trim().toLowerCase()
          : null;

    const createdBy = user.displayName || user.email || user.yvUserId;
    const createdByEmail = user.email ? user.email.trim().toLowerCase() : null;
    const creationSource = isPrivateProfile
      ? "PRIVATE_PROFILE_BY_USER"
      : isAdmin
        ? "ADMIN"
        : "MATCH_SEEKER";
    const visibility = isPrivateProfile ? "PRIVATE" : "PUBLIC";
    const tags = isPrivateProfile ? [] : isAdmin ? ["Added by Admin"] : [];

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
      ...(isPrivateProfile ? { skipGlobalNameIndex: true } : {}),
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
        visibility,
        createdAt: now,
        updatedAt: now,
        status: isPrivateProfile ? "PRIVATE" : "NOT_VERIFIED",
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

    if (isPrivateProfile) {
      // Create corresponding private user-owned record in the existing Alliance store
      // with NO fake receiver account or fake receiver profile ID.
      const effectiveUnitId = unitId || "vastalliance";
      const privateAllianceId = buildPrivateProfileAllianceId(
        effectiveUnitId,
        user.yvUserId,
        result.seeker.seekerUniqueId
      );
      await getUnitDataPlane(options?.unit).alliances.upsertAllianceAtomic({
        allianceId: privateAllianceId,
        unitId: effectiveUnitId,
        profileIdA: result.seeker.seekerUniqueId,
        profileIdB: result.seeker.seekerUniqueId,
        mutate: (existing) => {
          if (existing) return { alliance: existing };
          return {
            alliance: {
              allianceId: privateAllianceId,
              recordKind: "PRIVATE_PROFILE",
              unitId: effectiveUnitId,
              pairKey: `private::${result.seeker.seekerUniqueId}`,
              participantProfileIds: [result.seeker.seekerUniqueId],
              participantUserIds: [user.yvUserId],
              orientationInitialized: false,
              senderId: user.yvUserId,
              receiverId: "",
              senderProfileId: result.seeker.seekerUniqueId,
              receiverProfileId: "",
              interestState: "NONE",
              contactEnabled: false,
              contactEnabledAt: null,
              contacted: false,
              contactedAt: null,
              contactedByUserId: null,
              contactedByProfileId: null,
              interestSentAt: null,
              interestAcceptedAt: null,
              interestCancelledAt: null,
              senderState: {
                userId: user.yvUserId,
                profileId: result.seeker.seekerUniqueId,
                saved: true,
                savedAt: now,
                hidden: false,
                hiddenAt: null,
              },
              receiverState: {
                userId: "",
                profileId: "",
                saved: false,
                savedAt: null,
                hidden: false,
                hiddenAt: null,
              },
              sharedEvents: [],
              privateEntries: [
                {
                  entryId: generatePrefixedId("note"),
                  authorId: user.yvUserId,
                  authorProfileId: result.seeker.seekerUniqueId,
                  visibility: "PRIVATE",
                  eventType: "PROFILE_SAVED",
                  message: "Created private profile in Saved Profiles.",
                  createdAt: now,
                },
              ],
              createdAt: now,
              updatedAt: now,
            },
          };
        },
      });
    } else if (!isAdmin && unitId) {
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

    if (isPrivateSeekerProfile(existing) && existing.ownerUserId !== user.yvUserId) {
      // Do not even leak existence of another user's private profile (including to UnitAdmins).
      const err = new Error("Seeker profile not found.") as Error & { status?: number };
      err.status = 404;
      throw err;
    }

    if (isDraftSeekerProfile(existing) && !canUserAccessSeeker(user, existing)) {
      // Do not leak existence of another owner's unreviewed Draft profile.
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
    let profileTypeConfirmed = !existing.profileTypeUnknown;
    if (options?.profileType !== undefined && options.profileType !== null && String(options.profileType).trim() !== "") {
      const validatedType = normalizeProfileTypeValue(options.profileType);
      if (!validatedType) {
        const err = new Error(
          'Invalid Profile Type. Must be either "BRIDE" or "GROOM".'
        ) as Error & { status?: number };
        err.status = 400;
        throw err;
      }
      nextProfileType = validatedType;
      profileTypeConfirmed = true;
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
        profileTypeConfirmed = true;
      }
    }

    if (existing.profileTypeUnknown && !profileTypeConfirmed) {
      const err = new Error(
        "Please select Profile Type (Bride or Groom) before saving."
      ) as Error & { status?: number };
      err.status = 400;
      throw err;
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

    const wasDraft = isDraftSeekerProfile(existing);
    const isPrivate = isPrivateSeekerProfile(existing);
    // Draft-to-final-status transition strictly follows existing VMV moderation policy:
    // - Private profiles always retain PRIVATE.
    // - Non-private Draft profiles transition to NOT_VERIFIED (awaiting authorized moderation).
    // - Completing biodata NEVER auto-assigns VERIFIED.
    const nextStatus = isPrivate
      ? "PRIVATE"
      : wasDraft
        ? "NOT_VERIFIED"
        : existing.status;

    const extractedParts = extractNamePartsFromFullName(updatedName);
    const nameKey = extractedParts.valid
      ? buildNormalizedSeekerNameKey(extractedParts.firstName, extractedParts.surname)
      : null;

    const updatedFirstName = existing.firstName || nameKey?.firstName || "";
    const updatedSurname = existing.surname || nameKey?.surname || "";
    const updatedNormFirst =
      existing.normalizedFirstName || nameKey?.normalizedFirstName || updatedFirstName.toLowerCase();
    const updatedNormSurname =
      existing.normalizedSurname || nameKey?.normalizedSurname || updatedSurname.toLowerCase();
    const updatedNormFull =
      existing.normalizedFullName || nameKey?.normalizedFullName || updatedName.toLowerCase();

    const nextImportMetadata = existing.importMetadata
      ? {
          ...existing.importMetadata,
          profileTypeDetected: true,
          ...(wasDraft
            ? {
                draftReviewedAt: now,
                draftReviewedByUserId: user.yvUserId,
              }
            : {}),
        }
      : undefined;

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
      profileTypeUnknown: false,
      candidateIdentity: profileMeta.candidateIdentity,
      candidateGender: profileMeta.candidateGender,
      firstName: updatedFirstName,
      surname: updatedSurname,
      normalizedFirstName: updatedNormFirst,
      normalizedSurname: updatedNormSurname,
      normalizedFullName: updatedNormFull,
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
      ...(nextImportMetadata ? { importMetadata: nextImportMetadata } : {}),
      createdBy: existing.createdBy,
      createdByUserId: existing.createdByUserId,
      createdByEmail: existing.createdByEmail,
      createdByRole: existing.createdByRole,
      creationSource: existing.creationSource,
      ...(existing.visibility ? { visibility: existing.visibility } : {}),
      createdAt: existing.createdAt,
      status: nextStatus,
      tags: existing.tags,
      moderationHistory: existing.moderationHistory,
      isDeleted: false,
    };

    await store.updateSeeker(updated);

    if (wasDraft && !isPrivate && !isUnitAdminRole(user.role) && unit?.unitId) {
      await this.reconcilePrimaryAfterMutation({ user, unit });
    }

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
   * Deactivates (`IGNORED`) or reactivates (`NOT_VERIFIED` for owners, `VERIFIED`/`NOT_VERIFIED` for UnitAdmin)
   * a candidate profile and safely replaces `primaryProfileId` if the primary profile was deactivated.
   */
  async updateSeekerStatus(
    seekerUniqueId: string,
    user: VastSessionUser,
    nextStatus: "NOT_VERIFIED" | "VERIFIED" | "IGNORED",
    unit?: UnitDataScope | null
  ): Promise<{ seeker: SeekerRecord; primaryProfileId: string | null }> {
    assertAuthenticated(user);
    const store = this.getStore(unit);
    const existing = await this.getSeekerForEdit(seekerUniqueId, user, unit);

    if (isPrivateSeekerProfile(existing)) {
      const err = new Error(
        'Private profiles must always retain "PRIVATE" status and cannot receive moderation statuses.'
      ) as Error & { status?: number; code?: string };
      err.status = 400;
      err.code = "PRIVATE_PROFILE_STATUS_LOCKED";
      throw err;
    }

    if (isDraftSeekerProfile(existing)) {
      const err = new Error(
        "Draft profiles must be reviewed and saved in Edit Bio-Data before changing status."
      ) as Error & { status?: number; code?: string };
      err.status = 400;
      err.code = "DRAFT_REVIEW_REQUIRED";
      throw err;
    }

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
   * UnitAdmin-only: list all non-private active seeker records in the unit.
   * Private profiles (`PRIVATE_PROFILE_BY_USER`) are strictly excluded even for UnitAdmins.
   */
  async listSeekers(
    adminUser: VastSessionUser,
    unit?: UnitDataScope | null
  ): Promise<SeekerRecord[]> {
    assertAdmin(adminUser);
    const all = await this.getStore(unit).listSeekers();
    return all.filter((r) => !isPrivateSeekerProfile(r) && !isDraftSeekerProfile(r));
  }

  /**
   * UnitAdmin-only: updates moderation status (`NOT_VERIFIED` | `VERIFIED` | `IGNORED`) on a
   * non-private `SeekerRecord` with audit trail preservation. Strictly rejects private profiles.
   */
  async updateSeekerModerationStatus(
    seekerUniqueId: string,
    adminUser: VastSessionUser,
    nextStatus: "NOT_VERIFIED" | "VERIFIED" | "IGNORED",
    reason?: string,
    unit?: UnitDataScope | null
  ): Promise<SeekerRecord> {
    assertAdmin(adminUser);
    const store = this.getStore(unit);
    const existing = await store.getSeekerById(seekerUniqueId);
    if (!existing || existing.isDeleted) {
      const err = new Error("Profile not found.") as Error & { status?: number };
      err.status = 404;
      throw err;
    }
    if (unit?.unitId && existing.unitId && existing.unitId !== unit.unitId) {
      const err = new Error("Profile not found.") as Error & { status?: number };
      err.status = 404;
      throw err;
    }
    if (isPrivateSeekerProfile(existing)) {
      const err = new Error("Profile not found.") as Error & { status?: number };
      err.status = 404;
      throw err;
    }
    if (isDraftSeekerProfile(existing)) {
      const err = new Error(
        "Draft profiles must be reviewed and saved in Edit Bio-Data before verification or moderation."
      ) as Error & { status?: number; code?: string };
      err.status = 400;
      err.code = "DRAFT_REVIEW_REQUIRED";
      throw err;
    }

    const now = new Date().toISOString();
    const tagSet = new Set(existing.tags || []);
    if (nextStatus === "VERIFIED") {
      tagSet.add("Verified by Admin");
    } else {
      tagSet.delete("Verified by Admin");
      tagSet.delete("Verified by UnitAdmin");
    }
    const auditEntry = {
      action:
        nextStatus === "VERIFIED"
          ? ("VERIFY" as const)
          : nextStatus === "IGNORED"
            ? ("IGNORE" as const)
            : ("STATUS_CHANGE" as const),
      actorId: adminUser.yvUserId,
      actorDisplayName: adminUser.displayName || adminUser.email || adminUser.yvUserId,
      timestamp: now,
      fromStatus:
        existing.status === "VERIFIED" || existing.status === "IGNORED"
          ? existing.status
          : ("NOT_VERIFIED" as const),
      toStatus: nextStatus,
      reason: reason?.trim() || undefined,
    };

    const updated: SeekerRecord = {
      ...existing,
      status: nextStatus,
      tags: Array.from(tagSet),
      moderationHistory: [auditEntry, ...(existing.moderationHistory || [])],
      updatedAt: now,
    };
    await store.updateSeeker(updated);
    return updated;
  }

  /**
   * Lists seeker records owned by the currently authenticated user in the unit.
   * Excludes private user-only profiles by default so matching/My Profile never mix them in.
   */
  async listOwnSeekers(
    user: VastSessionUser,
    unit?: UnitDataScope | null,
    options?: { includePrivate?: boolean; includeDrafts?: boolean }
  ): Promise<SeekerRecord[]> {
    assertAuthenticated(user);
    const list = await this.getStore(unit).listSeekersByOwner(user.yvUserId, user.email);
    return list.filter((r) => {
      if (!options?.includePrivate && isPrivateSeekerProfile(r)) return false;
      if (!options?.includeDrafts && isDraftSeekerProfile(r)) return false;
      return true;
    });
  }
}

export const seekerService = new SeekerService();
