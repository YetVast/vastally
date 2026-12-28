import {
  findLegacyBirthDate,
  hasUsableContactDetails,
  mapLegacyProfileToCardDto,
  toCandidateProfileCardDto,
} from "@/lib/seeker/profile-card";
import { formatBirthYearMonth, formatFullBirthDate } from "@/lib/seeker/match-filters";
import {
  buildSelectiveSharedProfileDto,
  formatSelectedDetailsLines,
} from "@/lib/seeker/share-items";
import { unitPaths } from "@/lib/vmv/unit-paths";
import {
  findLinkedMemberId,
  resolveProfileAccess,
  type AccessRefusal,
} from "@/services/profile-access.service";
import { profileShareService, scopeAllowsAnonymousNotes } from "@/services/profile-share.service";
import type { AllianceViewerDto, CandidateProfileCardDto } from "@/types/alliance";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

export interface SharedProfileMetadataResult {
  title: string;
  description: string;
  /** Address of the first shared photo, for link previews. */
  ogImagePath?: string;
  allowOpenGraphProfile: boolean;
  nocache: boolean;
}

/** Says nothing about whether the profile exists, let alone whose it is. */
const PLAIN_METADATA: SharedProfileMetadataResult = {
  title: "Shared Profile — Vivaha Maha Vedika",
  description: "Sign in to view this profile on Vivaha Maha Vedika.",
  allowOpenGraphProfile: false,
  nocache: true,
};

function sharedPhotoPath(unit: UnitRecord, profileId: string, fileId: string, token: string) {
  const { api } = unitPaths(unit.slug);
  return `${api}/profiles/${encodeURIComponent(profileId)}/share-photo/${encodeURIComponent(fileId)}?share=${encodeURIComponent(token)}`;
}

/**
 * Page title and link preview of `/[unitSlug]/profile/[profileId]`. Anybody who has the address
 * can read these, and chat apps fetch them unasked. So a name appears only for a viewer who may
 * open the profile, or for a share link that works without signing in.
 */
export async function getSharedProfileMetadata(
  ctx: ServerAuthorizationContext | null,
  unit: UnitRecord,
  rawProfileId: string,
  options: { shareToken?: string | null } = {}
): Promise<SharedProfileMetadataResult> {
  const profileId = rawProfileId.trim();
  const token = options.shareToken?.trim();
  const titleFor = (name: string) => (unit.displayName ? `${name} (${unit.displayName})` : name);

  if (token) {
    const check = await profileShareService.validateShareTokenForAccess(unit, profileId, token);
    if (!check.ok) return PLAIN_METADATA;
    const { tokenRecord, seeker, legacy, isPrivateProfile, showFullBirthDate } = check.data;
    if (!ctx && !scopeAllowsAnonymousNotes(tokenRecord.scope)) return PLAIN_METADATA;

    const birthDate = seeker ? seeker.dateOfBirth : findLegacyBirthDate(legacy!);
    const photoId = seeker && tokenRecord.selectedItems?.photoFileIds[0];
    return {
      title: titleFor(seeker?.fullName ?? legacy!.name),
      // Everything the sharer chose goes on one line, after the date of birth.
      description: [
        showFullBirthDate ? formatFullBirthDate(birthDate) : formatBirthYearMonth(birthDate),
        ...formatSelectedDetailsLines(tokenRecord.selectedItems?.details),
      ]
        .filter(Boolean)
        .join(" * "),
      ...(photoId ? { ogImagePath: sharedPhotoPath(unit, profileId, photoId, token) } : {}),
      allowOpenGraphProfile: true,
      nocache: isPrivateProfile || !seeker,
    };
  }

  const access = await resolveProfileAccess(ctx, unit, profileId);
  if (!access.ok) return PLAIN_METADATA;
  return {
    title: titleFor(access.seeker?.fullName ?? access.legacy!.name),
    description: "",
    allowOpenGraphProfile: false,
    nocache: true,
  };
}

/** What a share link shows: name, date of birth and status, plus only the items chosen for it. */
export async function getSharedProfileForAnonymousToken(
  unit: UnitRecord,
  profileId: string,
  rawToken: string
) {
  const validation = await profileShareService.validateShareTokenForAccess(
    unit,
    profileId,
    rawToken
  );
  if (!validation.ok) return validation;

  const { tokenRecord, seeker, legacy, isPrivateProfile, showFullBirthDate } = validation.data;
  const baseCard = seeker
    ? toCandidateProfileCardDto(seeker, unit, {
        audience: "match",
        isPrimary: false,
        contactDetailsVisible: false,
        showFullBirthDate,
      })
    : mapLegacyProfileToCardDto(legacy!);
  const profile = buildSelectiveSharedProfileDto({
    baseCard,
    selectedItems: tokenRecord.selectedItems ?? null,
    scopedPhotos: baseCard.photos.map((photo) => ({
      ...photo,
      previewUrl: sharedPhotoPath(unit, baseCard.profileId, photo.fileId, rawToken.trim()),
    })),
  });
  return {
    ok: true as const,
    profile,
    isPrivateProfile,
    authorUserId: tokenRecord.authorUserId,
    allowAnonymousNotes: scopeAllowsAnonymousNotes(tokenRecord.scope),
    hasSelectedContacts: profile.contactDetails.length > 0,
  };
}

export type SharedProfileResolution =
  | {
      ok: true;
      profile: CandidateProfileCardDto;
      alliance: AllianceViewerDto | null;
      viewerRole: "SEEKER" | "UNIT_ADMIN";
      isOwner: boolean;
      isPrivateProfile: boolean;
      canEdit: boolean;
      editHref: string | null;
      actorProfileId: string | null;
      sourceCollection: "seekers" | "profiles";
    }
  | { ok: false; reason: Exclude<AccessRefusal, "HIDDEN"> };

/** The full profile page for somebody who is signed in and allowed to see it. */
export async function getSharedProfileForViewer(
  ctx: ServerAuthorizationContext | null,
  unit: UnitRecord,
  profileId: string
): Promise<SharedProfileResolution> {
  const access = await resolveProfileAccess(ctx, unit, profileId);
  if (!access.ok) {
    return { ok: false, reason: access.reason === "HIDDEN" ? "ACCESS_DENIED" : access.reason };
  }
  const { relation, seeker, legacy, alliance, primaryProfileId } = access;
  const view = {
    ok: true as const,
    alliance,
    viewerRole: relation === "admin" ? ("UNIT_ADMIN" as const) : ("SEEKER" as const),
    isOwner: relation === "owner" || relation === "author",
    isPrivateProfile: relation === "author",
  };
  if (!seeker) {
    return {
      ...view,
      profile: mapLegacyProfileToCardDto(legacy!),
      canEdit: false,
      editHref: null,
      actorProfileId: null,
      sourceCollection: "profiles",
    };
  }
  if (relation === "member") {
    return {
      ...view,
      profile: toCandidateProfileCardDto(seeker, unit, {
        audience: "match",
        isPrimary: false,
        contactDetailsVisible: alliance?.contactEnabled ?? false,
        hasLinkedAccount: Boolean(await findLinkedMemberId(seeker, unit)),
        hasAvailableContactInfo: hasUsableContactDetails(seeker),
      }),
      canEdit: false,
      editHref: null,
      actorProfileId: primaryProfileId,
      sourceCollection: "seekers",
    };
  }
  const editHref = unitPaths(unit.slug).editBioData(seeker.seekerUniqueId);
  return {
    ...view,
    profile: toCandidateProfileCardDto(seeker, unit, {
      audience: "owner",
      isPrimary: false,
      contactDetailsVisible: true,
    }),
    canEdit: true,
    editHref: relation === "author" ? `${editHref}?from=saved` : editHref,
    actorProfileId: relation === "admin" ? null : seeker.seekerUniqueId,
    sourceCollection: "seekers",
  };
}
