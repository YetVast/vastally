import { assertAdmin, assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { buildPrivateProfileAllianceId, newAllianceRecord } from "@/lib/db/alliance-helpers";
import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { HttpError } from "@/lib/errors";
import { makeTimelineEntry } from "@/lib/seeker/alliance-actions";
import { extractNamePartsFromFullName } from "@/lib/seeker/import-helpers";
import { formatBirthDateTimeDisplay } from "@/lib/seeker/match-filters";
import { buildNewSeekerRecord, cleanIdempotencyKey } from "@/lib/seeker/new-record";
import { verifiedEmail } from "@/lib/seeker/ownership";
import {
  buildInitialSeekerBiodata,
  buildNormalizedSeekerNameKey,
  canUserAccessSeeker,
  isDraftSeekerProfile,
  isPrivateSeekerProfile,
  projectDetailsFromBiodata,
  resolveProfileTypeMetadata,
  validateAddProfileInput,
  validateBirthDateTime,
} from "@/lib/seeker/profile";
import type { ModerationProfileStatus } from "@/lib/seeker/status";
import {
  isGenderEntry,
  isProfileTypeEntry,
  normalizeProfileTypeValue,
} from "@/lib/seeker/terminology";
import { getDocumentStorage } from "@/lib/storage";
import { getPublicUnitConfig } from "@/lib/vmv/unit-config";
import { isInUnit, reconcilePrimaryProfile } from "@/services/own-profiles.service";
import { seekerFileService } from "@/services/seeker-file.service";
import type { StructuredBiodata } from "@/types/biodata";
import type { CreateSeekerRecordInput, SeekerProfileType, SeekerRecord } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";

const COMBINED_BIRTH_LABELS = ["date & time of birth", "date and time of birth"];
const BIRTH_LABELS = ["date of birth", "birth time", ...COMBINED_BIRTH_LABELS];

const labelOf = (entry: { label: string }) => entry.label.trim().toLowerCase();
const notFound = () => new HttpError(404, "Seeker profile not found.");

/** What the reviewer chose, or what the biodata itself says; `null` when it says nothing. */
function readProfileType(chosen: unknown, biodata: StructuredBiodata): SeekerProfileType | null {
  const isChosen = chosen !== undefined && chosen !== null && String(chosen).trim() !== "";
  const raw = isChosen
    ? chosen
    : biodata.candidateDetails?.find(isProfileTypeEntry)?.value.trim();
  if (!raw) return null;
  const profileType = normalizeProfileTypeValue(raw);
  if (!profileType) {
    throw new HttpError(400, 'Invalid Profile Type. Must be either "BRIDE" or "GROOM".');
  }
  return profileType;
}

/** The birth fields sent on their own win over rows in the biodata, and those over what is stored. */
function readBirth(
  sent: { dateOfBirth?: unknown; timeOfBirth?: unknown },
  biodata: StructuredBiodata,
  existing: SeekerRecord,
  profileType: SeekerProfileType
) {
  const rows = biodata.candidateDetails ?? [];
  const row = (labels: string[]) => rows.find((entry) => labels.includes(labelOf(entry)));
  const combined = row(COMBINED_BIRTH_LABELS);
  const dateOfBirth = (
    typeof sent.dateOfBirth === "string"
      ? sent.dateOfBirth
      : combined?.dateValue || row(["date of birth"])?.dateValue || existing.dateOfBirth
  ).trim();
  const timeOfBirth = (
    typeof sent.timeOfBirth === "string"
      ? sent.timeOfBirth
      : combined?.timeValue || row(["birth time"])?.timeValue || existing.timeOfBirth
  ).trim();
  const errors = validateBirthDateTime(dateOfBirth, timeOfBirth, { profileType });
  const problem = errors.dateOfBirth || errors.timeOfBirth;
  if (problem) throw new HttpError(400, problem);
  return { dateOfBirth, timeOfBirth };
}

/** Candidate profiles: adding, reviewing, moderating and deleting them. */
export class SeekerService {
  /** Adds a candidate from the "enter details" form. */
  async createSeeker(
    user: VastSessionUser,
    input: Partial<CreateSeekerRecordInput>,
    { unit, referenceDate }: { unit: UnitDataScope; referenceDate?: Date }
  ): Promise<SeekerRecord & { deduplicated?: boolean }> {
    assertAuthenticated(user);
    const isAdmin = isUnitAdminRole(user.role);
    const isPrivate = input.visibility === "PRIVATE";
    const { data, errors } = validateAddProfileInput(input, {
      requireSeekerEmail: isAdmin && !isPrivate,
      referenceDate,
    });
    if (!data) {
      const message = Object.values(errors)[0] || "Please correct the highlighted fields.";
      throw new HttpError(400, message, "INVALID_PROFILE", { fieldErrors: errors });
    }

    const nowIso = new Date().toISOString();
    const record = buildNewSeekerRecord({
      user,
      unit,
      isPrivate,
      profileType: data.profileType,
      name: buildNormalizedSeekerNameKey(data.firstName, data.surname),
      dateOfBirth: data.dateOfBirth,
      timeOfBirth: data.timeOfBirth,
      familyEmail: data.seekerEmail,
      biodata: buildInitialSeekerBiodata(data),
      idempotencyKey: cleanIdempotencyKey(input.idempotencyKey),
      nowIso,
    });
    const result = await getUnitDataPlane(unit).seekers.createSeeker(record, {
      refuseDuplicate: !isPrivate,
    });
    if (!result.created) {
      // A member learns whom to ask, but not which profile it is.
      const details = isAdmin
        ? { existingSeekerId: result.duplicateOfSeekerId }
        : { adminContactPhone: (await getPublicUnitConfig(unit)).adminContactPhone };
      throw new HttpError(
        409,
        "A profile with this name and date of birth already exists.",
        "DUPLICATE_SEEKER_NAME",
        details
      );
    }

    if (isPrivate) await this.savePrivateProfile(result.seeker, user.yvUserId, unit);
    else if (!isAdmin) await reconcilePrimaryProfile(unit, user.yvUserId);
    return result.deduplicated ? { ...result.seeker, deduplicated: true } : result.seeker;
  }

  /** Private profiles are listed among their author's saved ones. */
  async savePrivateProfile(
    seeker: SeekerRecord,
    authorUserId: string,
    { unitId, ...unit }: UnitDataScope
  ): Promise<void> {
    const profileId = seeker.seekerUniqueId;
    const allianceId = buildPrivateProfileAllianceId(unitId, authorUserId, profileId);
    const nowIso = seeker.createdAt;
    await getUnitDataPlane({ unitId, ...unit }).alliances.upsertAllianceAtomic({
      allianceId,
      mutate: (existing) => ({
        alliance: existing ?? {
          ...newAllianceRecord(
            {
              allianceId,
              recordKind: "PRIVATE_PROFILE",
              unitId,
              senderId: authorUserId,
              senderProfileId: profileId,
            },
            nowIso
          ),
          privateEntries: [
            makeTimelineEntry({
              authorId: authorUserId,
              authorProfileId: profileId,
              visibility: "PRIVATE",
              eventType: "PROFILE_SAVED",
              message: "Created private profile in Saved Profiles.",
              nowIso,
            }),
          ],
        },
      }),
    });
  }

  async getSeekerForEdit(
    profileId: string,
    user: VastSessionUser,
    unit: UnitDataScope
  ): Promise<SeekerRecord> {
    assertAuthenticated(user);
    const { seekers } = getUnitDataPlane(unit);
    const seeker = await seekers.getSeekerById(profileId);
    if (!seeker || !isInUnit(seeker, unit)) throw notFound();
    if (!canUserAccessSeeker(user, seeker)) {
      // Do not even confirm that a private profile or somebody's draft exists.
      if (isPrivateSeekerProfile(seeker) || isDraftSeekerProfile(seeker)) throw notFound();
      throw new HttpError(
        403,
        "Forbidden: You do not have permission to access or edit this seeker profile."
      );
    }

    const email = verifiedEmail(user);
    if (!isUnitAdminRole(user.role) && !seeker.ownerUserId && email) {
      return (await seekers.claimOwnerUserId(profileId, user.yvUserId, email)) ?? seeker;
    }
    return seeker;
  }

  /** Saves reviewed biodata. A reviewed draft becomes a normal profile that awaits verification. */
  async updateSeekerBiodata(
    profileId: string,
    user: VastSessionUser,
    biodata: StructuredBiodata,
    unit: UnitDataScope,
    sent: { profileType?: unknown; dateOfBirth?: unknown; timeOfBirth?: unknown } = {}
  ): Promise<SeekerRecord> {
    const existing = await this.getSeekerForEdit(profileId, user, unit);
    if (!biodata || typeof biodata !== "object") {
      throw new HttpError(400, "Invalid biodata payload.");
    }
    const profileType =
      readProfileType(sent.profileType, biodata) ??
      (existing.profileTypeUnknown ? null : existing.profileType);
    if (!profileType) {
      throw new HttpError(400, "Please select Profile Type (Bride or Groom) before saving.");
    }
    const birth = readBirth(sent, biodata, existing, profileType);
    const check = validateBiodata(biodata, { profileType });
    if (!check.isValid) {
      throw new HttpError(
        400,
        check.errors[0]?.message || "Please resolve validation errors before saving."
      );
    }

    const { candidateIdentity, candidateGender, candidateGenderLabel } =
      resolveProfileTypeMetadata(profileType);
    const fullName = biodata.fullName.trim();
    // Type and birth always come first, once, and say the same as the profile's own fields.
    const fixedRows = [
      {
        id: `profile-type-${existing.seekerUniqueId}`,
        label: "Profile Type",
        value: candidateIdentity,
        fieldKind: "text" as const,
        sourceOrder: 1,
      },
      {
        id: `birth-datetime-${existing.seekerUniqueId}`,
        label: "Date & Time of Birth",
        value: formatBirthDateTimeDisplay(birth.dateOfBirth, birth.timeOfBirth),
        fieldKind: "date_time" as const,
        dateValue: birth.dateOfBirth,
        ...(birth.timeOfBirth ? { timeValue: birth.timeOfBirth } : {}),
        sourceOrder: 2,
      },
    ];
    const otherRows = (biodata.candidateDetails ?? [])
      .filter((entry) => !isProfileTypeEntry(entry) && !BIRTH_LABELS.includes(labelOf(entry)))
      .map((entry) => (isGenderEntry(entry) ? { ...entry, value: candidateGenderLabel } : entry));
    const savedBiodata: StructuredBiodata = {
      ...biodata,
      fullName,
      candidateNameLabel: `${candidateIdentity} Name`,
      candidateDetails: [...fixedRows, ...otherRows].map((entry, i) => ({
        ...entry,
        sortOrder: i + 1,
      })),
      personalInfo: { ...biodata.personalInfo, fullName },
    };

    const nowIso = new Date().toISOString();
    const isReviewedDraft = isDraftSeekerProfile(existing);
    const parts = extractNamePartsFromFullName(fullName);
    // An unchanged name keeps its split: only the family knows that "De Souza" is a surname.
    const isRenamed = fullName !== existing.fullName || !existing.firstName;
    const name =
      isRenamed && parts.valid
        ? buildNormalizedSeekerNameKey(parts.firstName, parts.surname)
        : null;
    // Working on the stored version keeps files that were uploaded in the meantime.
    const updated = await getUnitDataPlane(unit).seekers.changeSeeker(profileId, (current) => ({
      ...current,
      ...name,
      name: fullName,
      fullName,
      profileType,
      profileTypeUnknown: false,
      candidateIdentity,
      candidateGender,
      dateOfBirth: birth.dateOfBirth,
      timeOfBirth: birth.timeOfBirth,
      birthTime12h: format24HourTo12Hour(birth.timeOfBirth),
      biodata: savedBiodata,
      details: projectDetailsFromBiodata(savedBiodata),
      ...(current.importMetadata
        ? {
            importMetadata: {
              ...current.importMetadata,
              profileTypeDetected: true,
              ...(isReviewedDraft
                ? { draftReviewedAt: nowIso, draftReviewedByUserId: user.yvUserId }
                : {}),
            },
          }
        : {}),
      status: current.status === "DRAFT" ? "NOT_VERIFIED" : current.status,
      updatedAt: nowIso,
    }));
    if (!updated) throw notFound();

    if (isReviewedDraft && updated.ownerUserId) {
      await reconcilePrimaryProfile(unit, updated.ownerUserId);
    }
    return updated;
  }

  /**
   * Deletes a candidate together with everything that belongs to it: photos, the imported
   * document, share links, and other members' interest and notes.
   */
  async deleteSeeker(
    profileId: string,
    user: VastSessionUser,
    unit: UnitDataScope
  ): Promise<{ deleted: true; replacementPrimaryProfileId: string | null }> {
    const existing = await this.getSeekerForEdit(profileId, user, unit);
    const { seekers, alliances, shareTokens } = getUnitDataPlane(unit);
    const nowIso = new Date().toISOString();
    // From here on nobody can open it any more, even if one of the next steps fails.
    await seekers.changeSeeker(profileId, (current) => ({
      ...current,
      isDeleted: true,
      deletedAt: nowIso,
      deletedBy: user.yvUserId,
      updatedAt: nowIso,
    }));
    await Promise.all([
      shareTokens.deleteTokensForProfile(profileId),
      alliances.deleteAlliancesForProfile(profileId),
    ]);
    const replacementPrimaryProfileId = existing.ownerUserId
      ? await reconcilePrimaryProfile(unit, existing.ownerUserId)
      : null;

    try {
      const documentPath = existing.importMetadata?.sourceStoragePath;
      // Several candidates can come from one document; the last one takes it along.
      if (documentPath && !(await this.isDocumentShared(existing, documentPath, unit))) {
        await getDocumentStorage(unit).deleteDocument(documentPath);
      }
      await seekerFileService.deleteAllFiles(existing, unit);
      await seekers.deleteSeekerById(profileId);
    } catch (error) {
      // The hidden record stays, because it is the only list of the files still to be removed.
      console.error(`Could not remove every file of deleted profile ${profileId}:`, error);
    }
    return { deleted: true, replacementPrimaryProfileId };
  }

  private async isDocumentShared(seeker: SeekerRecord, path: string, unit: UnitDataScope) {
    const others = await getUnitDataPlane(unit).seekers.listSeekers();
    return others.some(
      (other) =>
        other.seekerUniqueId !== seeker.seekerUniqueId &&
        other.importMetadata?.sourceStoragePath === path
    );
  }

  /** Lets a family take its own candidate out of matching and back; admins may also verify. */
  async updateSeekerStatus(
    profileId: string,
    user: VastSessionUser,
    status: ModerationProfileStatus,
    unit: UnitDataScope
  ): Promise<{ seeker: SeekerRecord; primaryProfileId: string | null }> {
    const existing = await this.getSeekerForEdit(profileId, user, unit);
    if (isPrivateSeekerProfile(existing)) {
      throw new HttpError(
        400,
        'Private profiles must always retain "PRIVATE" status and cannot receive moderation statuses.',
        "PRIVATE_PROFILE_STATUS_LOCKED"
      );
    }
    if (isDraftSeekerProfile(existing)) {
      throw new HttpError(
        400,
        "Draft profiles must be reviewed and saved in Edit Bio-Data before changing status.",
        "DRAFT_REVIEW_REQUIRED"
      );
    }
    if (status === "VERIFIED" && !isUnitAdminRole(user.role)) {
      throw new HttpError(403, "Only UnitAdmins may mark a profile as verified.");
    }
    const seeker = await getUnitDataPlane(unit).seekers.changeSeeker(profileId, (current) => ({
      ...current,
      status,
      updatedAt: new Date().toISOString(),
    }));
    if (!seeker) throw notFound();
    return {
      seeker,
      primaryProfileId: seeker.ownerUserId
        ? await reconcilePrimaryProfile(unit, seeker.ownerUserId)
        : null,
    };
  }

  /** The bureau's own list. Private profiles are left out: admins may not see those either. */
  async listSeekers(admin: VastSessionUser, unit: UnitDataScope): Promise<SeekerRecord[]> {
    assertAdmin(admin);
    const seekers = await getUnitDataPlane(unit).seekers.listSeekers();
    return seekers.filter(
      (seeker) => !isPrivateSeekerProfile(seeker) && !isDraftSeekerProfile(seeker)
    );
  }

  /** The bureau verifies, ignores or reopens a profile; every change is kept on record. */
  async updateSeekerModerationStatus(
    profileId: string,
    admin: VastSessionUser,
    toStatus: ModerationProfileStatus,
    reason: string | undefined,
    unit: UnitDataScope
  ): Promise<SeekerRecord> {
    assertAdmin(admin);
    const nowIso = new Date().toISOString();
    const updated = await getUnitDataPlane(unit).seekers.changeSeeker(profileId, (current) => {
      if (!isInUnit(current, unit) || isPrivateSeekerProfile(current)) {
        throw new HttpError(404, "Profile not found.");
      }
      if (isDraftSeekerProfile(current)) {
        throw new HttpError(
          400,
          "Draft profiles must be reviewed and saved in Edit Bio-Data before verification or moderation.",
          "DRAFT_REVIEW_REQUIRED"
        );
      }
      const otherTags = (current.tags ?? []).filter(
        (tag) => tag !== "Verified by Admin" && tag !== "Verified by UnitAdmin"
      );
      return {
        ...current,
        status: toStatus,
        tags: toStatus === "VERIFIED" ? [...otherTags, "Verified by Admin"] : otherTags,
        moderationHistory: [
          {
            action:
              toStatus === "VERIFIED"
                ? "VERIFY"
                : toStatus === "IGNORED"
                  ? "IGNORE"
                  : "STATUS_CHANGE",
            actorId: admin.yvUserId,
            actorDisplayName: admin.displayName || admin.email || admin.yvUserId,
            timestamp: nowIso,
            fromStatus: current.status as ModerationProfileStatus,
            toStatus,
            ...(reason?.trim() ? { reason: reason.trim() } : {}),
          },
          ...(current.moderationHistory ?? []),
        ],
        updatedAt: nowIso,
      };
    });
    if (!updated) throw new HttpError(404, "Profile not found.");
    if (updated.ownerUserId) await reconcilePrimaryProfile(unit, updated.ownerUserId);
    return updated;
  }

  /** The caller's own candidates, without private ones and drafts unless asked for. */
  async listOwnSeekers(
    user: VastSessionUser,
    unit: UnitDataScope,
    include: { includePrivate?: boolean; includeDrafts?: boolean } = {}
  ): Promise<SeekerRecord[]> {
    assertAuthenticated(user);
    const seekers = await getUnitDataPlane(unit).seekers.listSeekersByOwner(
      user.yvUserId,
      verifiedEmail(user)
    );
    return seekers.filter(
      (seeker) =>
        (include.includePrivate || !isPrivateSeekerProfile(seeker)) &&
        (include.includeDrafts || !isDraftSeekerProfile(seeker))
    );
  }
}

export const seekerService = new SeekerService();
