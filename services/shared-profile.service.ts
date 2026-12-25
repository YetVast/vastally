import { getUnitDataPlane, getVmvSeekerStore, isVmvSeekerPersistenceConfigured } from "@/lib/db";
import {
  buildPrivateProfileAllianceId,
  buildUnlinkedTargetAllianceId,
  isUserParticipantInAlliance,
  toAllianceViewerDto,
} from "@/lib/db/alliance-helpers";
import { normalizeBiodataSections } from "@/lib/document-processing/mapping/biodataOrdering";
import { formatFullBirthDate } from "@/lib/seeker/match-filters";
import { isPrivateSeekerProfile } from "@/lib/seeker/profile";
import {
  buildSelectiveSharedProfileDto,
  formatSelectedDetailsLines,
} from "@/lib/seeker/share-items";
import { mapLegacyProfileToCardDto } from "@/services/admin-profiles.service";
import { allianceService, toCandidateProfileCardDto } from "@/services/alliance.service";
import {
  profileShareService,
  scopeAllowsAnonymousNotes,
} from "@/services/profile-share.service";
import { hasAdminPrecedenceForUnit } from "@/services/vmv-seeker.service";
import type { AllianceViewerDto, CandidateProfileCardDto } from "@/types/alliance";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

export interface SharedProfileMetadataResult {
  title: string;
  description: string;
  birthDateDisplay?: string;
  unitName?: string;
  /** Relative URL path to the token-gated primary selected image (used for og:image). */
  ogImagePath?: string;
  allowOpenGraphProfile: boolean;
  nocache: boolean;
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
  | {
      ok: false;
      reason: "UNAUTHENTICATED" | "UNIT_UNAVAILABLE" | "ACCESS_DENIED" | "NOT_FOUND";
    };

function isOwnedSeeker(
  record: SeekerRecord,
  userId: string,
  email: string | null
): boolean {
  if (record.ownerUserId) {
    return record.ownerUserId === userId;
  }
  if (record.ownerEmail && email) {
    return record.ownerEmail.trim().toLowerCase() === email.trim().toLowerCase();
  }
  return false;
}

function isStrictPrivateAuthor(
  record: SeekerRecord,
  ctx: ServerAuthorizationContext | null
): boolean {
  if (!ctx || !ctx.session.isValid || !ctx.userId) return false;
  return Boolean(record.ownerUserId && record.ownerUserId === ctx.userId);
}

function hasUsableContactDetails(record: SeekerRecord): boolean {
  const sections = normalizeBiodataSections(record.biodata);
  return sections.contactDetails.some(
    (c) => c.label.trim().length > 0 && c.value.trim().length > 0
  );
}

const GENERIC_PRIVATE_OR_RESTRICTED_METADATA: SharedProfileMetadataResult = {
  title: "Shared Profile — Vivaha Maha Vedika",
  description: "Sign in to view this profile on Vivaha Maha Vedika.",
  allowOpenGraphProfile: false,
  nocache: true,
};

const GENERIC_UNAVAILABLE_METADATA: SharedProfileMetadataResult = {
  title: "Profile Unavailable — Vivaha Maha Vedika",
  description: "This profile is not available.",
  allowOpenGraphProfile: false,
  nocache: true,
};

function buildMinimalTwoLineMetadata(params: {
  fullName: string;
  unitDisplayName: string;
  rawDateOfBirth?: string | null;
  nocache: boolean;
  selectedLines?: string[];
  ogImagePath?: string;
}): SharedProfileMetadataResult {
  const fullDob = formatFullBirthDate(params.rawDateOfBirth);
  const title = params.unitDisplayName
    ? `${params.fullName} (${params.unitDisplayName})`
    : params.fullName;
  const extraLines = params.selectedLines || [];
  // Keep every additional selected key-value pair on its own NEW LINE without silently
  // truncating fields. If the newline-delimited list is very long, fall back to compact
  // " * " separation so data completeness is always preserved.
  let description = fullDob || "";
  if (extraLines.length > 0) {
    const multiline = [fullDob, ...extraLines].filter(Boolean).join("\n");
    description =
      multiline.length <= 1200
        ? multiline
        : [fullDob, extraLines.join(" * ")].filter(Boolean).join("\n");
  }
  return {
    title,
    description,
    ...(fullDob ? { birthDateDisplay: fullDob } : {}),
    unitName: params.unitDisplayName,
    ...(params.ogImagePath ? { ogImagePath: params.ogImagePath } : {}),
    allowOpenGraphProfile: true,
    nocache: params.nocache,
  };
}

/**
 * Authorizes page / Open Graph metadata generation for `/[unitSlug]/profile/[profileId]`.
 *
 * Critical security guarantees:
 * - Returns strictly the simplified two-line preview for permitted profiles:
 *     Line 1: `<Full Name> (<Unit Name>)`
 *     Line 2: `<YYYY-Mmm-DD>` (full DOB including day when available)
 *   Never exposes Bride/Groom labels, "DOB:", "Unit:", marketing text, private notes,
 *   contact details, device metadata, or owner user IDs.
 * - For PRIVATE profiles: NEVER exposes name, DOB, or unit name unless either:
 *   (a) the caller is the verified author (`ownerUserId === ctx.userId`), or
 *   (b) a valid, active, unrevoked public-note `shareToken` bound to this exact
 *       unit + profile + author is supplied.
 * - When an invalid/revoked `shareToken` is supplied, ALWAYS returns generic metadata.
 */
export async function getSharedProfileMetadata(
  ctx: ServerAuthorizationContext | null,
  unit: UnitRecord,
  profileId: string,
  options?: { shareToken?: string | null }
): Promise<SharedProfileMetadataResult> {
  const cleanId = (profileId || "").trim();
  if (!cleanId) return GENERIC_UNAVAILABLE_METADATA;

  const rawShareToken = (options?.shareToken || "").trim();
  if (rawShareToken) {
    const tokenCheck = await profileShareService.validateShareTokenForAccess(
      unit,
      cleanId,
      rawShareToken
    );
    if (!tokenCheck.ok) {
      return GENERIC_PRIVATE_OR_RESTRICTED_METADATA;
    }
    const { tokenRecord, seeker, legacy, isPrivateProfile } = tokenCheck.data;
    const selectedLines = tokenRecord.selectedItems
      ? formatSelectedDetailsLines(tokenRecord.selectedItems.details)
      : [];
    const primaryPhotoId = tokenRecord.selectedItems?.photoFileIds?.[0] || null;
    const apiBase = unit.isLegacyDefaultUnit
      ? "/api"
      : `/api/units/${encodeURIComponent(unit.slug)}`;
    const ogImagePath =
      seeker && primaryPhotoId
        ? `${apiBase}/profiles/${encodeURIComponent(seeker.seekerUniqueId)}/share-photo/${encodeURIComponent(primaryPhotoId)}?share=${encodeURIComponent(rawShareToken)}`
        : undefined;

    if (seeker) {
      return buildMinimalTwoLineMetadata({
        fullName: seeker.fullName,
        unitDisplayName: unit.displayName,
        rawDateOfBirth: seeker.dateOfBirth,
        nocache: isPrivateProfile,
        selectedLines,
        ogImagePath,
      });
    }
    if (legacy) {
      const dobRow = (legacy.details || []).find((d) =>
        /date\s*of\s*birth|birth\s*date/i.test(d.label)
      );
      return buildMinimalTwoLineMetadata({
        fullName: legacy.name,
        unitDisplayName: unit.displayName,
        rawDateOfBirth: dobRow?.value,
        nocache: true,
        selectedLines,
      });
    }
    return GENERIC_UNAVAILABLE_METADATA;
  }

  if (unit.status !== "ACTIVE" && ctx?.platformRole !== "VMV_ADMIN") {
    return GENERIC_UNAVAILABLE_METADATA;
  }

  const dataPlane = getUnitDataPlane(unit);
  const seeker = await dataPlane.seekers.getSeekerById(cleanId);

  if (seeker) {
    if (seeker.isDeleted || (seeker.unitId && seeker.unitId !== unit.unitId)) {
      return GENERIC_UNAVAILABLE_METADATA;
    }

    // PRIVATE profile: strict author-only rule before returning ANY metadata!
    if (isPrivateSeekerProfile(seeker)) {
      if (!isStrictPrivateAuthor(seeker, ctx)) {
        return GENERIC_PRIVATE_OR_RESTRICTED_METADATA;
      }
      const authorMeta = buildMinimalTwoLineMetadata({
        fullName: seeker.fullName,
        unitDisplayName: unit.displayName,
        rawDateOfBirth: seeker.dateOfBirth,
        nocache: true,
      });
      return { ...authorMeta, allowOpenGraphProfile: false };
    }

    // Ignored/deactivated non-private profiles only expose metadata to owner or assigned UnitAdmin
    if (seeker.status === "IGNORED") {
      const canSeeIgnored =
        ctx &&
        ctx.session.isValid &&
        (isOwnedSeeker(seeker, ctx.userId, ctx.user.email) ||
          hasAdminPrecedenceForUnit(ctx, unit));
      if (!canSeeIgnored) {
        return GENERIC_UNAVAILABLE_METADATA;
      }
    }

    return buildMinimalTwoLineMetadata({
      fullName: seeker.fullName,
      unitDisplayName: unit.displayName,
      rawDateOfBirth: seeker.dateOfBirth,
      nocache: false,
    });
  }

  const legacy = await dataPlane.profiles.getProfileById(cleanId);
  if (!legacy || legacy.isDeleted || legacy.isTestProfile) {
    return GENERIC_UNAVAILABLE_METADATA;
  }

  if (legacy.status !== "VERIFIED") {
    const canSeeNonVerified =
      ctx &&
      ctx.session.isValid &&
      ((legacy.createdByUserId && legacy.createdByUserId === ctx.userId) ||
        hasAdminPrecedenceForUnit(ctx, unit));
    if (!canSeeNonVerified) {
      return GENERIC_UNAVAILABLE_METADATA;
    }
  }

  const dobRow = (legacy.details || []).find((d) =>
    /date\s*of\s*birth|birth\s*date/i.test(d.label)
  );
  const meta = buildMinimalTwoLineMetadata({
    fullName: legacy.name,
    unitDisplayName: unit.displayName,
    rawDateOfBirth: dobRow?.value,
    nocache: legacy.status !== "VERIFIED",
  });
  return {
    ...meta,
    allowOpenGraphProfile: legacy.status === "VERIFIED",
  };
}

/**
 * Resolves a narrowly scoped read-only profile DTO for an anonymous visitor possessing
 * a valid, active, unrevoked public-note share token.
 *
 * Security invariants:
 * - Never exposes contact details, author private notes, Alliance state, or owner IDs.
 * - Photo URLs point strictly to the token-gated image-only `share-photo` endpoint.
 */
export async function getSharedProfileForAnonymousToken(
  unit: UnitRecord,
  profileId: string,
  rawToken: string
): Promise<
  | {
      ok: true;
      profile: CandidateProfileCardDto;
      isPrivateProfile: boolean;
      authorUserId: string;
      allowAnonymousNotes: boolean;
      isSelectiveShare: boolean;
      hasSelectedContacts: boolean;
    }
  | {
      ok: false;
      reason: "INVALID" | "REVOKED" | "EXPIRED" | "UNAVAILABLE";
    }
> {
  const validation = await profileShareService.validateShareTokenForAccess(
    unit,
    profileId,
    rawToken
  );
  if (!validation.ok) {
    return { ok: false, reason: validation.reason };
  }

  const { tokenRecord, seeker, legacy, isPrivateProfile } = validation.data;
  const allowAnonymousNotes = scopeAllowsAnonymousNotes(tokenRecord.scope);
  const selectedItems = tokenRecord.selectedItems ?? null;
  const isSelectiveShare = Boolean(selectedItems);
  const apiBase = unit.isLegacyDefaultUnit
    ? "/api"
    : `/api/units/${encodeURIComponent(unit.slug)}`;
  const encodedToken = encodeURIComponent(rawToken.trim());

  if (seeker) {
    const baseDto = toCandidateProfileCardDto(seeker, unit, {
      audience: "match",
      isPrimary: false,
      contactDetailsVisible: false,
      hasLinkedAccount: false,
      hasAvailableContactInfo: false,
    });
    const scopedPhotos = baseDto.photos.map((p) => ({
      ...p,
      previewUrl: `${apiBase}/profiles/${encodeURIComponent(seeker.seekerUniqueId)}/share-photo/${encodeURIComponent(p.fileId)}?share=${encodedToken}`,
    }));

    if (selectedItems) {
      const selectiveDto = buildSelectiveSharedProfileDto({
        baseCard: baseDto,
        selectedItems,
        scopedPhotos,
      });
      return {
        ok: true,
        profile: selectiveDto,
        isPrivateProfile,
        authorUserId: tokenRecord.authorUserId,
        allowAnonymousNotes,
        isSelectiveShare: true,
        hasSelectedContacts: selectiveDto.contactDetails.length > 0,
      };
    }

    // Strict zero-unselected-data policy: when no additional info items or photos
    // were explicitly selected, expose ONLY the core identity (name, DOB, status) —
    // never fall back to exposing all uploaded photos or unselected biodata fields.
    const minimalDto = buildSelectiveSharedProfileDto({
      baseCard: baseDto,
      selectedItems: null,
      scopedPhotos: [],
    });
    return {
      ok: true,
      profile: minimalDto,
      isPrivateProfile,
      authorUserId: tokenRecord.authorUserId,
      allowAnonymousNotes,
      isSelectiveShare: true,
      hasSelectedContacts: false,
    };
  }

  if (legacy) {
    const legacyDto = mapLegacyProfileToCardDto(legacy);
    if (selectedItems) {
      const selectiveDto = buildSelectiveSharedProfileDto({
        baseCard: legacyDto,
        selectedItems,
        scopedPhotos: [],
      });
      return {
        ok: true,
        profile: selectiveDto,
        isPrivateProfile: false,
        authorUserId: tokenRecord.authorUserId,
        allowAnonymousNotes,
        isSelectiveShare: true,
        hasSelectedContacts: selectiveDto.contactDetails.length > 0,
      };
    }

    const minimalLegacyDto = buildSelectiveSharedProfileDto({
      baseCard: legacyDto,
      selectedItems: null,
      scopedPhotos: [],
    });
    return {
      ok: true,
      profile: minimalLegacyDto,
      isPrivateProfile: false,
      authorUserId: tokenRecord.authorUserId,
      allowAnonymousNotes,
      isSelectiveShare: true,
      hasSelectedContacts: false,
    };
  }

  return { ok: false, reason: "UNAVAILABLE" };
}

/**
 * Authorizes read-only access to a shared profile for `/[unitSlug]/profile/[profileId]`.
 * Never mutates profile visibility, status, or Alliance state.
 *
 * Security invariants:
 * - Unauthenticated callers receive `{ ok: false, reason: "UNAUTHENTICATED" }`.
 * - Unassigned UnitAdmins receive `{ ok: false, reason: "ACCESS_DENIED" }`.
 * - PRIVATE profiles (`visibility === "PRIVATE"` / `PRIVATE_PROFILE_BY_USER` / `status === "PRIVATE"`):
 *   STRICTLY ONLY `ownerUserId === ctx.userId` may view. No email fallback, no UnitAdmin bypass,
 *   no VMVAdmin bypass. Zero profile data returned on denial.
 * - Non-private Seeker profiles: allowed for owner, assigned UnitAdmin/VMVAdmin, opposite-type
 *   primary profile holders in the same unit, or existing Alliance participants (including hidden).
 *   `IGNORED` profiles are restricted to owner and assigned UnitAdmin/VMVAdmin.
 */
export async function getSharedProfileForViewer(
  ctx: ServerAuthorizationContext | null,
  unit: UnitRecord,
  profileId: string
): Promise<SharedProfileResolution> {
  if (!ctx || !ctx.session.isValid || !ctx.userId) {
    return { ok: false, reason: "UNAUTHENTICATED" };
  }

  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    return { ok: false, reason: "UNIT_UNAVAILABLE" };
  }

  // Block unassigned UnitAdmins from accessing profiles in another unit
  if (
    ctx.platformRole === "UNIT_ADMIN" &&
    !ctx.assignedUnitIds.includes(unit.unitId)
  ) {
    return { ok: false, reason: "ACCESS_DENIED" };
  }

  const cleanId = (profileId || "").trim();
  if (!cleanId) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  const dataPlane = getUnitDataPlane(unit);
  const editPrefix = unit.isLegacyDefaultUnit
    ? "/editBioData"
    : `/${encodeURIComponent(unit.slug)}/editBioData`;

  const seeker = await dataPlane.seekers.getSeekerById(cleanId);
  if (seeker) {
    if (seeker.isDeleted || (seeker.unitId && seeker.unitId !== unit.unitId)) {
      return { ok: false, reason: "NOT_FOUND" };
    }

    // CRITICAL: Private profiles are strictly author-only (even UnitAdmins and VMVAdmins are denied).
    if (isPrivateSeekerProfile(seeker)) {
      if (!isStrictPrivateAuthor(seeker, ctx)) {
        return { ok: false, reason: "ACCESS_DENIED" };
      }
      const privAllianceId = buildPrivateProfileAllianceId(
        unit.unitId,
        ctx.userId,
        seeker.seekerUniqueId
      );
      const privAllianceRaw = await dataPlane.alliances
        .getAllianceById(privAllianceId)
        .catch(() => null);
      const privAllianceDto = privAllianceRaw
        ? toAllianceViewerDto(privAllianceRaw, ctx.userId, seeker.seekerUniqueId)
        : null;

      return {
        ok: true,
        profile: toCandidateProfileCardDto(seeker, unit, {
          audience: "owner",
          isPrimary: false,
          contactDetailsVisible: true,
        }),
        alliance: privAllianceDto,
        viewerRole: "SEEKER",
        isOwner: true,
        isPrivateProfile: true,
        canEdit: true,
        editHref: `${editPrefix}/${encodeURIComponent(seeker.seekerUniqueId)}?from=saved`,
        actorProfileId: seeker.seekerUniqueId,
        sourceCollection: "seekers",
      };
    }

    const isOwner = isOwnedSeeker(seeker, ctx.userId, ctx.user.email);
    const isAdminHere = hasAdminPrecedenceForUnit(ctx, unit);

    if (isOwner) {
      const ownerUnlId = buildUnlinkedTargetAllianceId(
        unit.unitId,
        ctx.userId,
        seeker.seekerUniqueId
      );
      const ownerUnl = await dataPlane.alliances.getAllianceById(ownerUnlId).catch(() => null);
      const ownerAlliance =
        ownerUnl && ownerUnl.unitId === unit.unitId && ownerUnl.senderId === ctx.userId
          ? toAllianceViewerDto(ownerUnl, ctx.userId, seeker.seekerUniqueId)
          : null;
      return {
        ok: true,
        profile: toCandidateProfileCardDto(seeker, unit, {
          audience: "owner",
          isPrimary: false,
          contactDetailsVisible: true,
        }),
        alliance: ownerAlliance,
        viewerRole: "SEEKER",
        isOwner: true,
        isPrivateProfile: false,
        canEdit: true,
        editHref: `${editPrefix}/${encodeURIComponent(seeker.seekerUniqueId)}`,
        actorProfileId: seeker.seekerUniqueId,
        sourceCollection: "seekers",
      };
    }

    if (isAdminHere) {
      const adminUnlId = buildUnlinkedTargetAllianceId(
        unit.unitId,
        ctx.userId,
        seeker.seekerUniqueId
      );
      const adminUnl = await dataPlane.alliances.getAllianceById(adminUnlId).catch(() => null);
      const adminAlliance =
        adminUnl && adminUnl.unitId === unit.unitId && adminUnl.senderId === ctx.userId
          ? toAllianceViewerDto(adminUnl, ctx.userId, seeker.seekerUniqueId)
          : null;
      return {
        ok: true,
        profile: toCandidateProfileCardDto(seeker, unit, {
          audience: "owner",
          isPrimary: false,
          contactDetailsVisible: true,
        }),
        alliance: adminAlliance,
        viewerRole: "UNIT_ADMIN",
        isOwner: false,
        isPrivateProfile: false,
        canEdit: true,
        editHref: `${editPrefix}/${encodeURIComponent(seeker.seekerUniqueId)}`,
        actorProfileId: null,
        sourceCollection: "seekers",
      };
    }

    // External Seeker viewer on a non-private profile
    if (seeker.status === "IGNORED") {
      return { ok: false, reason: "ACCESS_DENIED" };
    }

    const own = await allianceService.getOwnProfilesWithPrimary(ctx, unit);
    const isOppositeToPrimary = Boolean(
      own.primaryProfile && own.primaryProfile.profileType !== seeker.profileType
    );

    let viewerAllianceDto: AllianceViewerDto | null = null;
    if (own.primaryProfileId) {
      const pairAl = await dataPlane.alliances
        .getAllianceByProfilePair(unit.unitId, own.primaryProfileId, seeker.seekerUniqueId)
        .catch(() => null);
      if (pairAl && isUserParticipantInAlliance(pairAl, ctx.userId)) {
        viewerAllianceDto = toAllianceViewerDto(pairAl, ctx.userId, own.primaryProfileId);
      }
    }
    if (!viewerAllianceDto) {
      const unlId = buildUnlinkedTargetAllianceId(
        unit.unitId,
        ctx.userId,
        seeker.seekerUniqueId
      );
      const unlAl = await dataPlane.alliances.getAllianceById(unlId).catch(() => null);
      if (unlAl && unlAl.unitId === unit.unitId && unlAl.senderId === ctx.userId) {
        viewerAllianceDto = toAllianceViewerDto(
          unlAl,
          ctx.userId,
          own.primaryProfileId || seeker.seekerUniqueId
        );
      }
    }

    if (!isOppositeToPrimary && !viewerAllianceDto) {
      return { ok: false, reason: "ACCESS_DENIED" };
    }

    let hasLinkedAccount = false;
    if (seeker.ownerUserId && isVmvSeekerPersistenceConfigured()) {
      const reg = await getVmvSeekerStore()
        .getSeekerByUserAndUnit(seeker.ownerUserId, unit.unitId)
        .catch(() => null);
      hasLinkedAccount = Boolean(reg && reg.status === "ACTIVE");
    }

    const contactDetailsVisible = Boolean(
      viewerAllianceDto?.contactEnabled || viewerAllianceDto?.contacted
    );

    return {
      ok: true,
      profile: toCandidateProfileCardDto(seeker, unit, {
        audience: "match",
        isPrimary: false,
        contactDetailsVisible,
        hasLinkedAccount,
        hasAvailableContactInfo: hasUsableContactDetails(seeker),
      }),
      alliance: viewerAllianceDto,
      viewerRole: "SEEKER",
      isOwner: false,
      isPrivateProfile: false,
      canEdit: false,
      editHref: null,
      actorProfileId: own.primaryProfileId,
      sourceCollection: "seekers",
    };
  }

  // Fallback: legacy `profiles` collection
  const legacy = await dataPlane.profiles.getProfileById(cleanId);
  if (!legacy || legacy.isDeleted || legacy.isTestProfile) {
    return { ok: false, reason: "NOT_FOUND" };
  }

  const isLegacyOwner = Boolean(legacy.createdByUserId && legacy.createdByUserId === ctx.userId);
  const isAdminHere = hasAdminPrecedenceForUnit(ctx, unit);

  if (legacy.status !== "VERIFIED" && !isLegacyOwner && !isAdminHere) {
    return { ok: false, reason: "ACCESS_DENIED" };
  }

  const legacyUnlId = buildUnlinkedTargetAllianceId(unit.unitId, ctx.userId, legacy.profileId);
  const legacyUnl = await dataPlane.alliances.getAllianceById(legacyUnlId).catch(() => null);
  const legacyAlliance =
    legacyUnl && legacyUnl.unitId === unit.unitId && legacyUnl.senderId === ctx.userId
      ? toAllianceViewerDto(legacyUnl, ctx.userId, legacy.profileId)
      : null;

  return {
    ok: true,
    profile: mapLegacyProfileToCardDto(legacy),
    alliance: legacyAlliance,
    viewerRole: isAdminHere ? "UNIT_ADMIN" : "SEEKER",
    isOwner: isLegacyOwner,
    isPrivateProfile: false,
    canEdit: false,
    editHref: null,
    actorProfileId: null,
    sourceCollection: "profiles",
  };
}
