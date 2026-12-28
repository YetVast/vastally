import { assertAdmin, assertAuthenticated, isUnitAdminRole } from "@/lib/auth/rbac";
import { getUnitDataPlane, type UnitDataScope } from "@/lib/db";
import { buildPrivateProfileAllianceId, newAllianceRecord } from "@/lib/db/alliance-helpers";
import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import { birthLabelKind } from "@/lib/document-processing/mapping/detailLabels";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import { HttpError } from "@/lib/errors";
import { makeTimelineEntry } from "@/lib/seeker/alliance-actions";
import { readBiodata } from "@/lib/seeker/biodata-input";
import { splitFullName } from "@/lib/seeker/import-helpers";
import { buildNewSeekerRecord, cleanIdempotencyKey } from "@/lib/seeker/new-record";
import { verifiedEmail } from "@/lib/seeker/ownership";
import {
  birthRow,
  buildInitialSeekerBiodata,
  buildNormalizedSeekerNameKey,
  canUserAccessSeeker,
  isDraftSeekerProfile,
  isPrivateSeekerProfile,
  profileTypeRow,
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

const notFound = () => new HttpError(404, "Seeker profile not found.");

/** The profile type and birth that a reviewer sent, or else those already stored. */
function readFixedFields(
  sent: { profileType?: unknown; dateOfBirth?: unknown; timeOfBirth?: unknown },
  existing: SeekerRecord
) {
  const isChosen = String(sent.profileType ?? "").trim() !== "";
  const profileType = isChosen
    ? normalizeProfileTypeValue(sent.profileType)
    : existing.profileTypeUnknown
      ? null
      : existing.profileType;
  if (!profileType) {
    throw new HttpError(
      400,
      isChosen
        ? 'Invalid Profile Type. Must be either "BRIDE" or "GROOM".'
        : "Please select Profile Type (Bride or Groom) before saving."
    );
  }
  const read = (value: unknown, stored: string) =>
    (typeof value === "string" ? value : stored).trim();
  const dateOfBirth = read(sent.dateOfBirth, existing.dateOfBirth);
  const timeOfBirth = read(sent.timeOfBirth, existing.timeOfBirth);
  const errors = validateBirthDateTime(dateOfBirth, timeOfBirth, { profileType });
  const problem = errors.dateOfBirth || errors.timeOfBirth;
  if (problem) throw new HttpError(400, problem);
  return { profileType, dateOfBirth, timeOfBirth };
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
    sentBiodata: unknown,
    unit: UnitDataScope,
    sentFields: { profileType?: unknown; dateOfBirth?: unknown; timeOfBirth?: unknown } = {}
  ): Promise<SeekerRecord> {
    const existing = await this.getSeekerForEdit(profileId, user, unit);
    const biodata = readBiodata(sentBiodata);
    const { profileType, dateOfBirth, timeOfBirth } = readFixedFields(sentFields, existing);
    const { isValid, sanitizedName: fullName, error } = validateName(biodata.fullName);
    if (!isValid) throw new HttpError(400, error!);

    const { candidateIdentity, candidateGender, candidateGenderLabel } =
      resolveProfileTypeMetadata(profileType);
    const savedBiodata: StructuredBiodata = {
      ...biodata,
      fullName,
      candidateNameLabel: `${candidateIdentity} Name`,
      // Type and birth always come first, once, and say the same as the profile's own fields.
      candidateDetails: [
        profileTypeRow(profileType),
        birthRow(dateOfBirth, timeOfBirth),
        ...biodata.candidateDetails
          .filter((row) => !isProfileTypeEntry(row) && !birthLabelKind(row.label))
          .map((row) => (isGenderEntry(row) ? { ...row, value: candidateGenderLabel } : row)),
      ],
      rawExtractedText: existing.biodata.rawExtractedText ?? "",
    };

    const nowIso = new Date().toISOString();
    const isReviewedDraft = isDraftSeekerProfile(existing);
    // An unchanged name keeps its split: only the family knows that "De Souza" is a surname.
    const isRenamed = fullName !== existing.fullName || !existing.firstName;
    const { firstName, surname } = splitFullName(fullName);
    const name = isRenamed ? buildNormalizedSeekerNameKey(firstName, surname) : null;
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
      dateOfBirth,
      timeOfBirth,
      birthTime12h: format24HourTo12Hour(timeOfBirth),
      biodata: savedBiodata,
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
