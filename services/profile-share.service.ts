import { getUnitDataPlane, getVmvSeekerStore, isVmvSeekerPersistenceConfigured } from "@/lib/db";
import {
  buildDeterministicAllianceId,
  buildPrivateProfileAllianceId,
  buildUnlinkedTargetAllianceId,
  canonicalizeProfilePair,
  isUserParticipantInAlliance,
  toAllianceViewerDto,
} from "@/lib/db/alliance-helpers";
import {
  fetchGitHubFileContent,
  isPathWithinSeekerFolder,
  isPathWithinUnitBoundary,
} from "@/lib/github/github-storage";
import { buildSanitizedDeviceMetadata } from "@/lib/seeker/device-metadata";
import { isImageUpload } from "@/lib/seeker/file-validation";
import { isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { buildShareProfilePath } from "@/lib/seeker/share";
import {
  sanitizeAndFreezeSelectedItems,
  toPortableSharePreferences,
} from "@/lib/seeker/share-items";
import {
  ANON_NOTE_TOKEN_MAX,
  ANON_NOTE_TOKEN_WINDOW_MS,
  checkAndRecordAnonymousNoteIpRateLimit,
  generateSignedProfileShareToken,
  hashShareToken,
  parseShareToken,
  sanitizeAnonymousNoteMessage,
  verifyShareTokenSignature,
} from "@/lib/seeker/share-token";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { mapLegacyProfileToCardDto } from "@/services/admin-profiles.service";
import { allianceService, toCandidateProfileCardDto } from "@/services/alliance.service";
import { hasAdminPrecedenceForUnit } from "@/services/vmv-seeker.service";
import type { AllianceRecord, AllianceTimelineEntry } from "@/types/alliance";
import type {
  AnonymousNoteClientMetadata,
  ProfileShareLinkSummaryDto,
  ProfileShareScope,
  ProfileShareTokenRecord,
  ShareSelectedDetailItem,
} from "@/types/profile-share";
import type { ProfileRecord } from "@/types/profile";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";

const MAX_ANONYMOUS_NOTE_LENGTH = 1000;

const VALID_SHARE_SCOPES = new Set<ProfileShareScope>([
  "VIEW_PROFILE_AND_ADD_NOTES",
  "VIEW_SELECTED_PROFILE",
  "VIEW_SELECTED_PROFILE_AND_ADD_NOTES",
]);

export function scopeAllowsAnonymousNotes(scope: ProfileShareScope): boolean {
  return (
    scope === "VIEW_PROFILE_AND_ADD_NOTES" ||
    scope === "VIEW_SELECTED_PROFILE_AND_ADD_NOTES"
  );
}

function createHttpError(message: string, status: number, code?: string): Error {
  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = status;
  if (code) err.code = code;
  return err;
}

function isOwnedSeeker(
  record: SeekerRecord,
  userId: string,
  email: string | null
): boolean {
  if (record.ownerUserId) return record.ownerUserId === userId;
  if (record.ownerEmail && email) {
    return record.ownerEmail.trim().toLowerCase() === email.trim().toLowerCase();
  }
  return false;
}

function isStrictPrivateAuthor(record: SeekerRecord, userId: string): boolean {
  return Boolean(record.ownerUserId && record.ownerUserId === userId);
}

function toSummaryDto(record: ProfileShareTokenRecord): ProfileShareLinkSummaryDto {
  const selectedItemCount = record.selectedItems
    ? record.selectedItems.details.length + record.selectedItems.photoFileIds.length
    : 0;
  return {
    shareId: record.shareId,
    scope: record.scope,
    status: record.status,
    selectedItemCount,
    expiresAt: record.expiresAt,
    submissionCount: record.submissionCount,
    lastUsedAt: record.lastUsedAt,
    createdAt: record.createdAt,
  };
}

interface AuthorizedShareTarget {
  sourceCollection: "seekers" | "profiles";
  seeker: SeekerRecord | null;
  legacy: ProfileRecord | null;
  isPrivateProfile: boolean;
  isOwnerOrAdmin: boolean;
  authorProfileId: string | null;
}

/**
 * Verifies an authenticated user is authorized to manage share links for a given profile
 * in the specified unit.
 *
 * Security invariants:
 * - PRIVATE profiles: strictly ONLY the verified author (`ownerUserId === ctx.userId`).
 *   No UnitAdmin, VMVAdmin, or other Seeker may create/list/revoke tokens.
 * - Cross-unit UnitAdmins are strictly denied.
 */
async function authorizeShareLinkAuthor(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  rawProfileId: string
): Promise<AuthorizedShareTarget> {
  if (!ctx.session.isValid || !ctx.userId) {
    throw createHttpError("Authentication required.", 401, "UNAUTHENTICATED");
  }
  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    throw createHttpError("Unit is currently unavailable.", 403, "UNIT_UNAVAILABLE");
  }
  if (ctx.platformRole === "UNIT_ADMIN" && !ctx.assignedUnitIds.includes(unit.unitId)) {
    throw createHttpError("Forbidden: Cross-unit access denied.", 403, "CROSS_UNIT_ACCESS_DENIED");
  }

  const cleanProfileId = (rawProfileId || "").trim();
  if (!cleanProfileId) {
    throw createHttpError("profileId is required.", 400, "INVALID_PROFILE_ID");
  }

  const dataPlane = getUnitDataPlane(unit);
  const seeker = await dataPlane.seekers.getSeekerById(cleanProfileId);

  if (seeker) {
    if (seeker.isDeleted || (seeker.unitId && seeker.unitId !== unit.unitId)) {
      throw createHttpError("Profile not found.", 404, "PROFILE_NOT_FOUND");
    }

    if (isPrivateSeekerProfile(seeker)) {
      if (!isStrictPrivateAuthor(seeker, ctx.userId)) {
        throw createHttpError("Profile not found.", 404, "PROFILE_NOT_FOUND");
      }
      return {
        sourceCollection: "seekers",
        seeker,
        legacy: null,
        isPrivateProfile: true,
        isOwnerOrAdmin: true,
        authorProfileId: seeker.seekerUniqueId,
      };
    }

    const isOwner = isOwnedSeeker(seeker, ctx.userId, ctx.user.email);
    const isAdminHere = hasAdminPrecedenceForUnit(ctx, unit);
    if (isOwner) {
      return {
        sourceCollection: "seekers",
        seeker,
        legacy: null,
        isPrivateProfile: false,
        isOwnerOrAdmin: true,
        authorProfileId: seeker.seekerUniqueId,
      };
    }
    if (isAdminHere) {
      return {
        sourceCollection: "seekers",
        seeker,
        legacy: null,
        isPrivateProfile: false,
        isOwnerOrAdmin: true,
        authorProfileId: null,
      };
    }

    if (seeker.status === "IGNORED") {
      throw createHttpError("Profile not found.", 404, "PROFILE_NOT_FOUND");
    }

    const own = await allianceService.getOwnProfilesWithPrimary(ctx, unit);
    const isOppositeToPrimary = Boolean(
      own.primaryProfile && own.primaryProfile.profileType !== seeker.profileType
    );
    let hasExistingAlliance = false;
    if (own.primaryProfileId) {
      const pairAl = await dataPlane.alliances
        .getAllianceByProfilePair(unit.unitId, own.primaryProfileId, seeker.seekerUniqueId)
        .catch(() => null);
      if (pairAl && isUserParticipantInAlliance(pairAl, ctx.userId)) {
        if (toAllianceViewerDto(pairAl, ctx.userId, own.primaryProfileId)) {
          hasExistingAlliance = true;
        }
      }
    }
    if (!hasExistingAlliance) {
      const unlId = buildUnlinkedTargetAllianceId(
        unit.unitId,
        ctx.userId,
        seeker.seekerUniqueId
      );
      const unlAl = await dataPlane.alliances.getAllianceById(unlId).catch(() => null);
      if (unlAl && unlAl.unitId === unit.unitId && unlAl.senderId === ctx.userId) {
        hasExistingAlliance = true;
      }
    }

    if (!isOppositeToPrimary && !hasExistingAlliance) {
      throw createHttpError(
        "Forbidden: You are not authorized to share this profile.",
        403,
        "SHARE_ACCESS_DENIED"
      );
    }

    return {
      sourceCollection: "seekers",
      seeker,
      legacy: null,
      isPrivateProfile: false,
      isOwnerOrAdmin: false,
      authorProfileId: own.primaryProfileId,
    };
  }

  const legacy = await dataPlane.profiles.getProfileById(cleanProfileId);
  if (!legacy || legacy.isDeleted || legacy.isTestProfile) {
    throw createHttpError("Profile not found.", 404, "PROFILE_NOT_FOUND");
  }
  const isLegacyOwner = Boolean(legacy.createdByUserId && legacy.createdByUserId === ctx.userId);
  const isAdminHere = hasAdminPrecedenceForUnit(ctx, unit);
  if (legacy.status !== "VERIFIED" && !isLegacyOwner && !isAdminHere) {
    throw createHttpError("Forbidden: Access denied.", 403, "SHARE_ACCESS_DENIED");
  }

  return {
    sourceCollection: "profiles",
    seeker: null,
    legacy,
    isPrivateProfile: false,
    isOwnerOrAdmin: isLegacyOwner || isAdminHere,
    authorProfileId: null,
  };
}

async function resolveAuthorAllianceTarget(params: {
  unit: UnitRecord;
  profileId: string;
  authorUserId: string;
  authorProfileId: string | null;
  seeker: SeekerRecord | null;
  isPrivateProfile: boolean;
}): Promise<{
  mode: "private_self" | "pair" | "viewer_private";
  allianceId: string;
  actorProfileId: string;
  targetOwnerUserId: string;
}> {
  const { unit, profileId, authorUserId, authorProfileId, seeker, isPrivateProfile } = params;
  const dataPlane = getUnitDataPlane(unit);

  if (isPrivateProfile) {
    return {
      mode: "private_self",
      allianceId: buildPrivateProfileAllianceId(unit.unitId, authorUserId, profileId),
      actorProfileId: profileId,
      targetOwnerUserId: "",
    };
  }

  if (seeker && authorProfileId) {
    const isAuthorOwner = Boolean(seeker.ownerUserId && seeker.ownerUserId === authorUserId);
    if (!isAuthorOwner) {
      const authorProfile = await dataPlane.seekers.getSeekerById(authorProfileId);
      const authorProfileValid = Boolean(
        authorProfile &&
          !authorProfile.isDeleted &&
          !isPrivateSeekerProfile(authorProfile) &&
          authorProfile.ownerUserId === authorUserId &&
          authorProfile.seekerUniqueId !== profileId
      );
      if (authorProfileValid && seeker.ownerUserId && seeker.ownerUserId !== authorUserId) {
        let targetLinked = false;
        if (isVmvSeekerPersistenceConfigured()) {
          const reg = await getVmvSeekerStore()
            .getSeekerByUserAndUnit(seeker.ownerUserId, unit.unitId)
            .catch(() => null);
          targetLinked = Boolean(reg && reg.status === "ACTIVE");
        }
        if (targetLinked) {
          return {
            mode: "pair",
            allianceId: buildDeterministicAllianceId(unit.unitId, authorProfileId, profileId),
            actorProfileId: authorProfileId,
            targetOwnerUserId: seeker.ownerUserId,
          };
        }
      }
    }
  }

  return {
    mode: "viewer_private",
    allianceId: buildUnlinkedTargetAllianceId(unit.unitId, authorUserId, profileId),
    actorProfileId: profileId,
    targetOwnerUserId: "",
  };
}

function buildInitialAllianceRecord(params: {
  mode: "private_self" | "pair" | "viewer_private";
  allianceId: string;
  unitId: string;
  authorUserId: string;
  actorProfileId: string;
  targetProfileId: string;
  targetOwnerUserId: string;
  nowIso: string;
}): AllianceRecord {
  const {
    mode,
    allianceId,
    unitId,
    authorUserId,
    actorProfileId,
    targetProfileId,
    targetOwnerUserId,
    nowIso,
  } = params;

  if (mode === "private_self") {
    return {
      allianceId,
      recordKind: "PRIVATE_PROFILE",
      unitId,
      pairKey: `private::${targetProfileId}`,
      participantProfileIds: [targetProfileId],
      participantUserIds: [authorUserId],
      orientationInitialized: false,
      senderId: authorUserId,
      receiverId: "",
      senderProfileId: targetProfileId,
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
        userId: authorUserId,
        profileId: targetProfileId,
        saved: false,
        savedAt: null,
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
      privateEntries: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (mode === "pair") {
    const pair = canonicalizeProfilePair(actorProfileId, targetProfileId);
    return {
      allianceId,
      unitId,
      pairKey: `${pair[0]}::${pair[1]}`,
      participantProfileIds: pair,
      participantUserIds: Array.from(new Set([authorUserId, targetOwnerUserId])),
      orientationInitialized: false,
      senderId: authorUserId,
      receiverId: targetOwnerUserId,
      senderProfileId: actorProfileId,
      receiverProfileId: targetProfileId,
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
        userId: authorUserId,
        profileId: actorProfileId,
        saved: false,
        savedAt: null,
        hidden: false,
        hiddenAt: null,
      },
      receiverState: {
        userId: targetOwnerUserId,
        profileId: targetProfileId,
        saved: false,
        savedAt: null,
        hidden: false,
        hiddenAt: null,
      },
      sharedEvents: [],
      privateEntries: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  return {
    allianceId,
    recordKind: "UNLINKED_TARGET_STATE",
    unitId,
    pairKey: `unlinked::${authorUserId}::${targetProfileId}`,
    participantProfileIds: [targetProfileId],
    participantUserIds: [authorUserId],
    orientationInitialized: false,
    senderId: authorUserId,
    receiverId: "",
    senderProfileId: targetProfileId,
    receiverProfileId: targetProfileId,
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
      userId: authorUserId,
      profileId: targetProfileId,
      saved: false,
      savedAt: null,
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
    privateEntries: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Atomically marks a profile saved inside the specified author's private Alliance record
 * without duplicating records or mutating existing notes, orientation, or hidden flags.
 */
async function ensureSavedInAuthorAllianceAtomic(params: {
  unit: UnitRecord;
  profileId: string;
  authorUserId: string;
  authorProfileId: string | null;
  seeker: SeekerRecord | null;
  isPrivateProfile: boolean;
  reasonMessage: string;
  nowIso: string;
  extraPrivateEntry?: AllianceTimelineEntry;
}): Promise<{ autoSaved: boolean }> {
  const target = await resolveAuthorAllianceTarget({
    unit: params.unit,
    profileId: params.profileId,
    authorUserId: params.authorUserId,
    authorProfileId: params.authorProfileId,
    seeker: params.seeker,
    isPrivateProfile: params.isPrivateProfile,
  });

  const outcome = await getUnitDataPlane(params.unit).alliances.upsertAllianceAtomic({
    allianceId: target.allianceId,
    unitId: params.unit.unitId,
    profileIdA: target.mode === "pair" ? target.actorProfileId : params.profileId,
    profileIdB: params.profileId,
    mutate: (existing) => {
      const base =
        existing ??
        buildInitialAllianceRecord({
          mode: target.mode,
          allianceId: target.allianceId,
          unitId: params.unit.unitId,
          authorUserId: params.authorUserId,
          actorProfileId: target.actorProfileId,
          targetProfileId: params.profileId,
          targetOwnerUserId: target.targetOwnerUserId,
          nowIso: params.nowIso,
        });

      const isSender =
        target.mode !== "pair" || base.senderId === params.authorUserId;
      const nextSenderState = { ...base.senderState };
      const nextReceiverState = { ...base.receiverState };
      const myState = isSender ? nextSenderState : nextReceiverState;

      const addedEntries: AllianceTimelineEntry[] = [];
      let autoSaved = false;
      if (!myState.saved) {
        myState.saved = true;
        myState.savedAt = myState.savedAt || params.nowIso;
        autoSaved = true;
        addedEntries.push({
          entryId: generatePrefixedId("note"),
          authorId: params.authorUserId,
          authorProfileId: isSender ? base.senderProfileId : base.receiverProfileId,
          visibility: "PRIVATE",
          eventType: "PROFILE_SAVED",
          message: params.reasonMessage,
          createdAt: params.nowIso,
        });
      }
      if (params.extraPrivateEntry) {
        addedEntries.push({
          ...params.extraPrivateEntry,
          authorProfileId:
            target.mode === "pair"
              ? target.actorProfileId
              : target.mode === "private_self"
                ? params.profileId
                : null,
        });
      }

      if (addedEntries.length === 0) {
        return { alliance: base, result: { autoSaved: false } };
      }

      return {
        alliance: {
          ...base,
          senderState: nextSenderState,
          receiverState: nextReceiverState,
          privateEntries: [...(base.privateEntries || []), ...addedEntries],
          updatedAt: params.nowIso,
        },
        result: { autoSaved },
      };
    },
  });

  return { autoSaved: Boolean(outcome.result?.autoSaved) };
}

export interface ValidatedShareTokenContext {
  tokenRecord: ProfileShareTokenRecord;
  seeker: SeekerRecord | null;
  legacy: ProfileRecord | null;
  sourceCollection: "seekers" | "profiles";
  isPrivateProfile: boolean;
}

export type ShareTokenValidationResult =
  | { ok: true; data: ValidatedShareTokenContext }
  | { ok: false; reason: "INVALID" | "REVOKED" | "EXPIRED" | "UNAVAILABLE" };

export class ProfileShareService {
  /**
   * Lists active (non-revoked, non-expired) share links created strictly by `ctx.userId`
   * for `profileId` inside `unit`. Never returns raw tokens or token hashes.
   */
  async listActiveShareLinks(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string
  ): Promise<ProfileShareLinkSummaryDto[]> {
    await authorizeShareLinkAuthor(ctx, unit, profileId);
    const records = await getUnitDataPlane(unit).shareTokens.listByProfile(profileId.trim());
    const nowMs = Date.now();
    return records
      .filter(
        (r) =>
          r.unitId === unit.unitId &&
          r.authorUserId === ctx.userId &&
          r.status === "ACTIVE" &&
          !r.revokedAt &&
          (!r.expiresAt || Date.parse(r.expiresAt) > nowMs)
      )
      .map(toSummaryDto);
  }

  /**
   * Auto-saves a profile into the authenticated sharing author's Saved Profiles
   * when sharing/copying a normal link without minting a capability token.
   */
  async recordAuthorProfileShare(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    now: Date = new Date()
  ): Promise<{ saved: true; autoSaved: boolean }> {
    const cleanProfileId = profileId.trim();
    const target = await authorizeShareLinkAuthor(ctx, unit, cleanProfileId);
    const { autoSaved } = await ensureSavedInAuthorAllianceAtomic({
      unit,
      profileId: cleanProfileId,
      authorUserId: ctx.userId,
      authorProfileId: target.authorProfileId,
      seeker: target.seeker,
      isPrivateProfile: target.isPrivateProfile,
      reasonMessage: "Automatically saved this profile when sharing its link.",
      nowIso: now.toISOString(),
    });
    return { saved: true, autoSaved };
  }

  /**
   * Generates a new cryptographically secure, HMAC-signed capability share link
   * (for public notes, selective field/photo sharing, or both).
   * Persists ONLY the SHA-256 hash server-side and returns the raw token strictly once.
   * Automatically adds the profile to the sharing author's Saved Profiles without duplicates.
   */
  async getSavedSharePreferences(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<ShareProfilePreferences | null> {
    if (!ctx.userId || !isVmvSeekerPersistenceConfigured()) return null;
    try {
      const reg = await getVmvSeekerStore().getSeekerByUserAndUnit(ctx.userId, unit.unitId);
      return reg?.shareProfilePreferences ?? null;
    } catch {
      return null;
    }
  }

  async saveSharePreferencesForAuthor(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    selectedItems: unknown,
    now: Date = new Date()
  ): Promise<ShareProfilePreferences | null> {
    if (!ctx.userId || !isVmvSeekerPersistenceConfigured()) return null;
    const target = await authorizeShareLinkAuthor(ctx, unit, profileId.trim());
    const authCard = target.seeker
      ? toCandidateProfileCardDto(target.seeker, unit, {
          audience: target.isOwnerOrAdmin ? "owner" : "match",
          contactDetailsVisible: target.isOwnerOrAdmin,
        })
      : target.legacy
        ? (() => {
            const c = mapLegacyProfileToCardDto(target.legacy);
            return target.isOwnerOrAdmin
              ? c
              : { ...c, contactDetails: [], contactDetailsVisible: false };
          })()
        : null;
    if (!authCard) return null;

    const frozen = sanitizeAndFreezeSelectedItems(authCard, selectedItems);
    if (!frozen) return null;

    const prefs = toPortableSharePreferences(frozen, now.toISOString());
    const store = getVmvSeekerStore();
    const reg = await store.getSeekerByUserAndUnit(ctx.userId, unit.unitId);
    if (!reg || reg.status !== "ACTIVE") return null;

    const updated = await store.updateSharePreferencesInUnitAtomic({
      seekerId: reg.seekerId,
      unitId: unit.unitId,
      yvUserId: ctx.userId,
      preferences: prefs,
      now,
    });
    return updated.ok ? updated.seeker.shareProfilePreferences ?? null : null;
  }

  async createPublicNoteShareLink(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    options?: {
      now?: Date;
      expiresInDays?: number | null;
      allowPublicNotes?: boolean;
      selectedItems?: unknown;
      replaceShareId?: string | null;
      savePreferences?: boolean;
    }
  ): Promise<{
    shareId: string;
    shareToken: string;
    sharePath: string;
    scope: ProfileShareScope;
    selectedDetails: ShareSelectedDetailItem[];
    selectedPhotoFileIds: string[];
    savedPreferences?: ShareProfilePreferences | null;
    autoSaved: boolean;
    expiresAt: string | null;
    createdAt: string;
  }> {
    const cleanProfileId = profileId.trim();
    const target = await authorizeShareLinkAuthor(ctx, unit, cleanProfileId);
    const allowPublicNotes = options?.allowPublicNotes !== false;

    // Build authoritative DTO matching caller permissions so unauthorized contact details
    // can never be frozen into a selective share link by a non-owner/non-admin.
    let frozenSelected = null;
    if (options?.selectedItems) {
      let authCard = null;
      if (target.seeker) {
        authCard = toCandidateProfileCardDto(target.seeker, unit, {
          audience: target.isOwnerOrAdmin ? "owner" : "match",
          contactDetailsVisible: target.isOwnerOrAdmin,
        });
      } else if (target.legacy) {
        const legacyCard = mapLegacyProfileToCardDto(target.legacy);
        authCard = target.isOwnerOrAdmin
          ? legacyCard
          : { ...legacyCard, contactDetails: [], contactDetailsVisible: false };
      }
      if (authCard) {
        frozenSelected = sanitizeAndFreezeSelectedItems(authCard, options.selectedItems);
      }
    }

    const hasSelected = Boolean(
      frozenSelected &&
        (frozenSelected.details.length > 0 || frozenSelected.photoFileIds.length > 0)
    );

    // Always mint content-capable scopes so future in-place edits to selected info items
    // NEVER invalidate the HMAC signature or force a URL change. Only toggling access mode
    // ("Anyone Can Add Notes") mints a new token.
    const scope: ProfileShareScope = allowPublicNotes
      ? "VIEW_SELECTED_PROFILE_AND_ADD_NOTES"
      : "VIEW_SELECTED_PROFILE";

    // Prevent unused var warning while keeping semantics explicit
    void hasSelected;

    const now = options?.now ?? new Date();
    const nowIso = now.toISOString();
    const expiresAt =
      options?.expiresInDays && options.expiresInDays > 0
        ? new Date(now.getTime() + options.expiresInDays * 86400 * 1000).toISOString()
        : null;

    const { rawToken, tokenHash, shareId } = generateSignedProfileShareToken({
      unitId: unit.unitId,
      profileId: cleanProfileId,
      authorUserId: ctx.userId,
      scope,
    });

    const record: ProfileShareTokenRecord = {
      tokenHash,
      shareId,
      unitId: unit.unitId,
      profileId: cleanProfileId,
      authorUserId: ctx.userId,
      authorProfileId: target.authorProfileId,
      scope,
      status: "ACTIVE",
      ...(frozenSelected ? { selectedItems: frozenSelected } : {}),
      expiresAt,
      submissionCount: 0,
      recentSubmissionTimestamps: [],
      lastUsedAt: null,
      revokedAt: null,
      revokedByUserId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await getUnitDataPlane(unit).shareTokens.createToken(record);

    // Revoke previously active link when toggling scope or replacing items so stale
    // anonymous links are never left active unintentionally.
    if (options?.replaceShareId && options.replaceShareId.trim()) {
      await this.revokeShareLink(
        ctx,
        unit,
        cleanProfileId,
        options.replaceShareId.trim(),
        now
      ).catch(() => {
        // Ignore if already revoked or not found
      });
    }

    // Persist account-level default share preferences ONLY when explicitly requested
    let savedPreferences: ShareProfilePreferences | null | undefined;
    if (options?.savePreferences && frozenSelected && isVmvSeekerPersistenceConfigured()) {
      try {
        const store = getVmvSeekerStore();
        const reg = await store.getSeekerByUserAndUnit(ctx.userId, unit.unitId);
        if (reg && reg.status === "ACTIVE") {
          const prefs = toPortableSharePreferences(frozenSelected, nowIso);
          const updated = await store.updateSharePreferencesInUnitAtomic({
            seekerId: reg.seekerId,
            unitId: unit.unitId,
            yvUserId: ctx.userId,
            preferences: prefs,
            now,
          });
          if (updated.ok) {
            savedPreferences = updated.seeker.shareProfilePreferences ?? null;
          }
        }
      } catch {
        // Non-fatal; active share token is still minted
      }
    }

    // Automatically add this profile to the sharing author's Saved Profiles (no duplicates)
    const { autoSaved } = await ensureSavedInAuthorAllianceAtomic({
      unit,
      profileId: cleanProfileId,
      authorUserId: ctx.userId,
      authorProfileId: target.authorProfileId,
      seeker: target.seeker,
      isPrivateProfile: target.isPrivateProfile,
      reasonMessage: "Automatically saved this profile when generating a share link.",
      nowIso,
    });

    return {
      shareId,
      shareToken: rawToken,
      sharePath: buildShareProfilePath(unit.slug, cleanProfileId, rawToken),
      scope,
      selectedDetails: frozenSelected?.details ?? [],
      selectedPhotoFileIds: frozenSelected?.photoFileIds ?? [],
      ...(savedPreferences !== undefined ? { savedPreferences } : {}),
      autoSaved,
      expiresAt,
      createdAt: nowIso,
    };
  }

  /**
   * Updates the frozen content configuration (`selectedItems`) of an existing active
   * share link IN-PLACE without changing its token, shareId, URL, scope, or access mode.
   *
   * Content configuration is strictly decoupled from access configuration: adding,
   * removing, clearing, or applying preferred info items never regenerates the URL
   * or modifies authentication/anonymous-note permissions.
   */
  async updateShareLinkContent(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    shareId: string,
    options: {
      selectedItems: unknown;
      savePreferences?: boolean;
      now?: Date;
    }
  ): Promise<{
    shareId: string;
    scope: ProfileShareScope;
    selectedDetails: ShareSelectedDetailItem[];
    selectedPhotoFileIds: string[];
    savedPreferences?: ShareProfilePreferences | null;
    updatedAt: string;
  }> {
    const cleanProfileId = profileId.trim();
    const cleanShareId = shareId.trim();
    if (!cleanShareId) {
      throw createHttpError("shareId is required.", 400, "INVALID_SHARE_ID");
    }
    const target = await authorizeShareLinkAuthor(ctx, unit, cleanProfileId);

    const store = getUnitDataPlane(unit).shareTokens;
    const records = await store.listByProfile(cleanProfileId);
    const match = records.find(
      (r) =>
        r.unitId === unit.unitId &&
        r.authorUserId === ctx.userId &&
        r.shareId === cleanShareId
    );
    if (!match) {
      throw createHttpError("Share link not found.", 404, "SHARE_LINK_NOT_FOUND");
    }
    const now = options.now ?? new Date();
    const nowIso = now.toISOString();
    if (match.status === "REVOKED" || match.revokedAt) {
      throw createHttpError("This share link has been revoked.", 409, "SHARE_LINK_REVOKED");
    }
    if (match.expiresAt && Date.parse(match.expiresAt) <= now.getTime()) {
      throw createHttpError("This share link has expired.", 409, "SHARE_LINK_EXPIRED");
    }

    // Build authoritative DTO matching caller permissions so non-owners cannot freeze contacts.
    const authCard = target.seeker
      ? toCandidateProfileCardDto(target.seeker, unit, {
          audience: target.isOwnerOrAdmin ? "owner" : "match",
          contactDetailsVisible: target.isOwnerOrAdmin,
        })
      : target.legacy
        ? (() => {
            const c = mapLegacyProfileToCardDto(target.legacy);
            return target.isOwnerOrAdmin
              ? c
              : { ...c, contactDetails: [], contactDetailsVisible: false };
          })()
        : null;

    const frozenSelected =
      authCard && options.selectedItems
        ? sanitizeAndFreezeSelectedItems(authCard, options.selectedItems)
        : null;

    const updated = await store.updateByTokenHashAtomic({
      tokenHash: match.tokenHash,
      mutate: (existing) => {
        if (
          existing.unitId !== unit.unitId ||
          existing.profileId !== cleanProfileId ||
          existing.authorUserId !== ctx.userId
        ) {
          throw createHttpError("Forbidden: Share link ownership mismatch.", 403);
        }
        if (existing.status === "REVOKED" || existing.revokedAt) {
          throw createHttpError(
            "This share link has been revoked.",
            409,
            "SHARE_LINK_REVOKED"
          );
        }
        // Explicitly preserve tokenHash, shareId, scope, status, and timestamps; update ONLY selectedItems.
        const nextRecord: ProfileShareTokenRecord = {
          ...existing,
          selectedItems: frozenSelected ?? null,
          updatedAt: nowIso,
        };
        if (!frozenSelected) {
          delete nextRecord.selectedItems;
        }
        return { record: nextRecord };
      },
    });

    if (!updated) {
      throw createHttpError("Share link not found.", 404, "SHARE_LINK_NOT_FOUND");
    }

    let savedPreferences: ShareProfilePreferences | null | undefined;
    if (options.savePreferences && frozenSelected && isVmvSeekerPersistenceConfigured()) {
      try {
        const seekerStore = getVmvSeekerStore();
        const reg = await seekerStore.getSeekerByUserAndUnit(ctx.userId, unit.unitId);
        if (reg && reg.status === "ACTIVE") {
          const prefs = toPortableSharePreferences(frozenSelected, nowIso);
          const prefUpdated = await seekerStore.updateSharePreferencesInUnitAtomic({
            seekerId: reg.seekerId,
            unitId: unit.unitId,
            yvUserId: ctx.userId,
            preferences: prefs,
            now,
          });
          if (prefUpdated.ok) {
            savedPreferences = prefUpdated.seeker.shareProfilePreferences ?? null;
          }
        }
      } catch {
        // Non-fatal; link content update succeeded
      }
    }

    return {
      shareId: cleanShareId,
      scope: updated.record.scope,
      selectedDetails: frozenSelected?.details ?? [],
      selectedPhotoFileIds: frozenSelected?.photoFileIds ?? [],
      ...(savedPreferences !== undefined ? { savedPreferences } : {}),
      updatedAt: nowIso,
    };
  }

  /**
   * Revokes a single share link owned by `ctx.userId` for `profileId`.
   */
  async revokeShareLink(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    shareId: string,
    now: Date = new Date()
  ): Promise<{ revoked: true; shareId: string }> {
    const cleanProfileId = profileId.trim();
    const cleanShareId = shareId.trim();
    if (!cleanShareId) {
      throw createHttpError("shareId is required.", 400, "INVALID_SHARE_ID");
    }
    await authorizeShareLinkAuthor(ctx, unit, cleanProfileId);

    const store = getUnitDataPlane(unit).shareTokens;
    const records = await store.listByProfile(cleanProfileId);
    const match = records.find(
      (r) =>
        r.unitId === unit.unitId &&
        r.authorUserId === ctx.userId &&
        r.shareId === cleanShareId
    );
    if (!match) {
      throw createHttpError("Share link not found.", 404, "SHARE_LINK_NOT_FOUND");
    }

    const nowIso = now.toISOString();
    await store.updateByTokenHashAtomic({
      tokenHash: match.tokenHash,
      mutate: (existing) => {
        if (
          existing.unitId !== unit.unitId ||
          existing.profileId !== cleanProfileId ||
          existing.authorUserId !== ctx.userId
        ) {
          throw createHttpError("Forbidden: Share link ownership mismatch.", 403);
        }
        return {
          record: {
            ...existing,
            status: "REVOKED",
            revokedAt: existing.revokedAt || nowIso,
            revokedByUserId: existing.revokedByUserId || ctx.userId,
            updatedAt: nowIso,
          },
        };
      },
    });

    return { revoked: true, shareId: cleanShareId };
  }

  /**
   * Revokes ALL active share links owned by `ctx.userId` for `profileId`.
   */
  async revokeAllShareLinks(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    now: Date = new Date()
  ): Promise<{ revokedCount: number }> {
    const cleanProfileId = profileId.trim();
    await authorizeShareLinkAuthor(ctx, unit, cleanProfileId);

    const store = getUnitDataPlane(unit).shareTokens;
    const records = await store.listByProfile(cleanProfileId);
    const activeOwned = records.filter(
      (r) =>
        r.unitId === unit.unitId &&
        r.authorUserId === ctx.userId &&
        r.status === "ACTIVE" &&
        !r.revokedAt
    );

    const nowIso = now.toISOString();
    let revokedCount = 0;
    for (const rec of activeOwned) {
      const updated = await store.updateByTokenHashAtomic({
        tokenHash: rec.tokenHash,
        mutate: (existing) => {
          if (
            existing.unitId !== unit.unitId ||
            existing.profileId !== cleanProfileId ||
            existing.authorUserId !== ctx.userId ||
            existing.status === "REVOKED"
          ) {
            return { record: existing, result: false };
          }
          return {
            record: {
              ...existing,
              status: "REVOKED",
              revokedAt: nowIso,
              revokedByUserId: ctx.userId,
              updatedAt: nowIso,
            },
            result: true,
          };
        },
      });
      if (updated?.result) revokedCount += 1;
    }

    return { revokedCount };
  }

  /**
   * Strictly validates a raw capability share token against:
   * - syntax & length bounds
   * - SHA-256 hash record lookup inside `unit`'s isolated store
   * - exact `unitId`, `profileId`, and allowlisted `scope`
   * - `ACTIVE` status and non-revoked / non-expired state
   * - constant-time HMAC-SHA256 signature verification
   * - underlying profile existence and (for PRIVATE profiles) matching author ownership
   */
  async validateShareTokenForAccess(
    unit: UnitRecord,
    rawProfileId: string,
    rawToken: string | null | undefined,
    now: Date = new Date()
  ): Promise<ShareTokenValidationResult> {
    if (unit.status !== "ACTIVE") {
      return { ok: false, reason: "UNAVAILABLE" };
    }
    const cleanProfileId = (rawProfileId || "").trim();
    if (!cleanProfileId || !parseShareToken(rawToken)) {
      return { ok: false, reason: "INVALID" };
    }

    const token = rawToken!.trim();
    const tokenHash = hashShareToken(token);
    const dataPlane = getUnitDataPlane(unit);
    const record = await dataPlane.shareTokens.getByTokenHash(tokenHash);
    if (!record) {
      return { ok: false, reason: "INVALID" };
    }
    if (
      record.unitId !== unit.unitId ||
      record.profileId !== cleanProfileId ||
      !VALID_SHARE_SCOPES.has(record.scope)
    ) {
      return { ok: false, reason: "INVALID" };
    }
    if (
      !verifyShareTokenSignature(token, {
        unitId: record.unitId,
        profileId: record.profileId,
        authorUserId: record.authorUserId,
        scope: record.scope,
      })
    ) {
      return { ok: false, reason: "INVALID" };
    }
    if (record.status === "REVOKED" || record.revokedAt) {
      return { ok: false, reason: "REVOKED" };
    }
    if (record.expiresAt && Date.parse(record.expiresAt) <= now.getTime()) {
      return { ok: false, reason: "EXPIRED" };
    }

    const seeker = await dataPlane.seekers.getSeekerById(cleanProfileId);
    if (seeker) {
      if (seeker.isDeleted || (seeker.unitId && seeker.unitId !== unit.unitId)) {
        return { ok: false, reason: "UNAVAILABLE" };
      }
      if (isPrivateSeekerProfile(seeker)) {
        if (!isStrictPrivateAuthor(seeker, record.authorUserId)) {
          return { ok: false, reason: "INVALID" };
        }
        return {
          ok: true,
          data: {
            tokenRecord: record,
            seeker,
            legacy: null,
            sourceCollection: "seekers",
            isPrivateProfile: true,
          },
        };
      }
      if (seeker.status === "IGNORED") {
        const isAuthorOwner = Boolean(
          seeker.ownerUserId && seeker.ownerUserId === record.authorUserId
        );
        if (!isAuthorOwner) {
          return { ok: false, reason: "UNAVAILABLE" };
        }
      }
      return {
        ok: true,
        data: {
          tokenRecord: record,
          seeker,
          legacy: null,
          sourceCollection: "seekers",
          isPrivateProfile: false,
        },
      };
    }

    const legacy = await dataPlane.profiles.getProfileById(cleanProfileId);
    if (!legacy || legacy.isDeleted || legacy.isTestProfile) {
      return { ok: false, reason: "UNAVAILABLE" };
    }
    if (legacy.status !== "VERIFIED") {
      const isLegacyOwner = Boolean(
        legacy.createdByUserId && legacy.createdByUserId === record.authorUserId
      );
      if (!isLegacyOwner) {
        return { ok: false, reason: "UNAVAILABLE" };
      }
    }

    return {
      ok: true,
      data: {
        tokenRecord: record,
        seeker: null,
        legacy,
        sourceCollection: "profiles",
        isPrivateProfile: false,
      },
    };
  }

  /**
   * Submits an anonymous note strictly authorized by a valid public-note share token.
   * Automatically saves the associated profile into the original sharing author's
   * Saved Profiles without duplicates while preserving existing notes.
   */
  async submitAnonymousNote(params: {
    unit: UnitRecord;
    profileId: string;
    rawToken: string;
    rawMessage: string;
    honeypot?: unknown;
    ipBucketKey: string;
    observedIpAddress?: string | null;
    ipSource?: "TRUSTED_PROXY" | "DIRECT_CONNECTION" | "UNAVAILABLE";
    userAgentHeader?: string | null;
    refererHeader?: string | null;
    clientMetadata?: AnonymousNoteClientMetadata | null;
    now?: Date;
  }): Promise<{ ok: true; submittedAt: string }> {
    const now = params.now ?? new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();

    if (typeof params.honeypot === "string" && params.honeypot.trim().length > 0) {
      throw createHttpError("Unable to submit note.", 400, "SPAM_REJECTED");
    }

    const cleanProfileId = (params.profileId || "").trim();
    const cleanMessage = sanitizeAnonymousNoteMessage(params.rawMessage);
    if (!cleanMessage) {
      throw createHttpError("Note text cannot be empty.", 400, "EMPTY_NOTE");
    }
    if (cleanMessage.length > MAX_ANONYMOUS_NOTE_LENGTH) {
      throw createHttpError(
        `Note must be ${MAX_ANONYMOUS_NOTE_LENGTH} characters or fewer.`,
        400,
        "NOTE_TOO_LONG"
      );
    }

    const validation = await this.validateShareTokenForAccess(
      params.unit,
      cleanProfileId,
      params.rawToken,
      now
    );
    if (!validation.ok) {
      throw createHttpError(
        validation.reason === "REVOKED"
          ? "This share link has been revoked and can no longer accept notes."
          : validation.reason === "EXPIRED"
            ? "This share link has expired."
            : "Invalid or unauthorized share link.",
        validation.reason === "UNAVAILABLE" ? 404 : 403,
        validation.reason === "REVOKED" ? "SHARE_TOKEN_REVOKED" : "SHARE_TOKEN_INVALID"
      );
    }

    const { tokenRecord, seeker, isPrivateProfile } = validation.data;

    // Strictly reject read-only selective share tokens from submitting notes
    if (!scopeAllowsAnonymousNotes(tokenRecord.scope)) {
      throw createHttpError(
        "This share link is view-only and does not permit adding notes.",
        403,
        "SHARE_SCOPE_READ_ONLY"
      );
    }

    const ipLimit = checkAndRecordAnonymousNoteIpRateLimit({
      ipBucketKey: params.ipBucketKey,
      tokenHash: tokenRecord.tokenHash,
      nowMs,
    });
    if (!ipLimit.allowed) {
      const err = createHttpError(
        "Too many notes submitted recently. Please try again later.",
        429,
        "RATE_LIMITED"
      ) as Error & { retryAfterSeconds?: number };
      err.retryAfterSeconds = ipLimit.retryAfterSeconds;
      throw err;
    }

    const dataPlane = getUnitDataPlane(params.unit);

    const tokenUpdate = await dataPlane.shareTokens.updateByTokenHashAtomic({
      tokenHash: tokenRecord.tokenHash,
      mutate: (existing) => {
        if (
          existing.unitId !== params.unit.unitId ||
          existing.profileId !== cleanProfileId ||
          existing.status !== "ACTIVE" ||
          existing.revokedAt
        ) {
          throw createHttpError(
            "This share link has been revoked and can no longer accept notes.",
            403,
            "SHARE_TOKEN_REVOKED"
          );
        }
        if (!scopeAllowsAnonymousNotes(existing.scope)) {
          throw createHttpError(
            "This share link is view-only and does not permit adding notes.",
            403,
            "SHARE_SCOPE_READ_ONLY"
          );
        }
        if (existing.expiresAt && Date.parse(existing.expiresAt) <= nowMs) {
          throw createHttpError("This share link has expired.", 403, "SHARE_TOKEN_EXPIRED");
        }
        const cutoffMs = nowMs - ANON_NOTE_TOKEN_WINDOW_MS;
        const kept = (existing.recentSubmissionTimestamps || []).filter(
          (ts) => Date.parse(ts) >= cutoffMs
        );
        if (kept.length >= ANON_NOTE_TOKEN_MAX) {
          throw createHttpError(
            "This share link has reached its hourly note limit. Please try again later.",
            429,
            "RATE_LIMITED"
          );
        }
        kept.push(nowIso);
        return {
          record: {
            ...existing,
            submissionCount: (existing.submissionCount || 0) + 1,
            recentSubmissionTimestamps: kept,
            lastUsedAt: nowIso,
            updatedAt: nowIso,
          },
        };
      },
    });

    if (!tokenUpdate) {
      throw createHttpError("Invalid or unauthorized share link.", 403, "SHARE_TOKEN_INVALID");
    }

    const deviceMetadata = buildSanitizedDeviceMetadata({
      submittedAt: nowIso,
      userAgentHeader: params.userAgentHeader,
      refererHeader: params.refererHeader,
      observedIpAddress: params.observedIpAddress,
      ipSource: params.ipSource,
      clientMetadata: params.clientMetadata,
    });

    const anonymousEntry: AllianceTimelineEntry = {
      entryId: generatePrefixedId("anote"),
      authorId: tokenRecord.authorUserId, // Scoped strictly to link author (no fake Auth identity!)
      authorProfileId: null,
      visibility: "PRIVATE",
      eventType: "ANONYMOUS_PRIVATE_COMMENT",
      message: cleanMessage,
      isAnonymous: true,
      contributorLabel: "Someone",
      source: "PUBLIC_SHARE_LINK",
      deviceMetadata,
      metadata: {
        shareId: tokenRecord.shareId,
      },
      createdAt: nowIso,
    };

    // Atomically append the anonymous note AND auto-save the profile in the author's Saved Profiles
    await ensureSavedInAuthorAllianceAtomic({
      unit: params.unit,
      profileId: cleanProfileId,
      authorUserId: tokenRecord.authorUserId,
      authorProfileId: tokenRecord.authorProfileId,
      seeker,
      isPrivateProfile,
      reasonMessage:
        "Automatically saved this profile when a note was submitted through your share link.",
      nowIso,
      extraPrivateEntry: anonymousEntry,
    });

    return { ok: true, submittedAt: nowIso };
  }

  /**
   * Streams a validated image photo strictly authorized by a valid share token.
   * For selective share tokens, strictly blocks any photo not explicitly selected by the author.
   * Never exposes PDFs or source documents.
   */
  async getSharedPhotoContentByToken(
    unit: UnitRecord,
    profileId: string,
    fileId: string,
    rawToken: string | null | undefined,
    options?: { requestOrigin?: string; fetchImpl?: typeof fetch }
  ): Promise<{ buffer: Buffer; contentType: string; originalFileName: string }> {
    const validation = await this.validateShareTokenForAccess(unit, profileId, rawToken);
    if (!validation.ok || !validation.data.seeker) {
      throw createHttpError("Photo not found.", 404, "SHARE_PHOTO_DENIED");
    }

    const { tokenRecord, seeker: candidate } = validation.data;

    // Strict photo allowlist: when no photos are selected (or photo is unselected),
    // NEVER allow access even with a valid token.
    const allowedPhotoIds = tokenRecord.selectedItems?.photoFileIds ?? [];
    if (!allowedPhotoIds.includes(fileId)) {
      throw createHttpError("Photo not found.", 404, "SHARE_PHOTO_NOT_SELECTED");
    }

    const matchFile = (candidate.uploadedFiles || []).find((f) => f.fileId === fileId);
    if (!matchFile) {
      throw createHttpError("Photo not found.", 404);
    }
    if (!isImageUpload(matchFile.mimeType)) {
      throw createHttpError(
        "Forbidden: Source documents and PDFs are strictly private.",
        403
      );
    }
    const expectedSeekerId = candidate.storageSeekerId || matchFile.seekerId;
    if (
      matchFile.unitId !== unit.unitId ||
      matchFile.candidateProfileId !== candidate.seekerUniqueId ||
      !isPathWithinUnitBoundary(matchFile.githubPath, unit) ||
      !isPathWithinSeekerFolder(matchFile.githubPath, expectedSeekerId, unit)
    ) {
      throw createHttpError("Forbidden: Invalid photo association.", 403);
    }

    const content = await fetchGitHubFileContent(matchFile.githubPath, unit, {
      requestOrigin: options?.requestOrigin,
      fetchImpl: options?.fetchImpl,
    });
    if (!content) {
      throw createHttpError("Photo could not be found in central storage.", 404);
    }

    return {
      buffer: content.buffer,
      contentType: matchFile.mimeType,
      originalFileName: matchFile.originalFileName,
    };
  }
}

export const profileShareService = new ProfileShareService();
