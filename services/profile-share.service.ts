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
  ANON_NOTE_TOKEN_MAX,
  ANON_NOTE_TOKEN_WINDOW_MS,
  checkAndRecordAnonymousNoteIpRateLimit,
  generateSignedProfileShareToken,
  hashShareToken,
  parseShareToken,
  PUBLIC_NOTES_SCOPE,
  sanitizeAnonymousNoteMessage,
  verifyShareTokenSignature,
} from "@/lib/seeker/share-token";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { allianceService } from "@/services/alliance.service";
import { hasAdminPrecedenceForUnit } from "@/services/vmv-seeker.service";
import type { AllianceRecord, AllianceTimelineEntry } from "@/types/alliance";
import type {
  AnonymousNoteClientMetadata,
  ProfileShareLinkSummaryDto,
  ProfileShareTokenRecord,
} from "@/types/profile-share";
import type { ProfileRecord } from "@/types/profile";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

const MAX_ANONYMOUS_NOTE_LENGTH = 1000;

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
  return {
    shareId: record.shareId,
    status: record.status,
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
  authorProfileId: string | null;
}

/**
 * Verifies an authenticated user is authorized to manage public-note share links
 * for a given profile in the specified unit.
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
        authorProfileId: seeker.seekerUniqueId,
      };
    }
    if (isAdminHere) {
      return {
        sourceCollection: "seekers",
        seeker,
        legacy: null,
        isPrivateProfile: false,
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
        "Forbidden: You are not authorized to share this profile with public notes.",
        403,
        "SHARE_ACCESS_DENIED"
      );
    }

    return {
      sourceCollection: "seekers",
      seeker,
      legacy: null,
      isPrivateProfile: false,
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
    authorProfileId: null,
  };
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
   * Lists active (non-revoked, non-expired) public-note share links created strictly
   * by `ctx.userId` for `profileId` inside `unit`. Never returns raw tokens or token hashes.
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
   * Generates a new cryptographically secure, HMAC-signed public-note share capability link.
   * Persists ONLY the SHA-256 hash server-side and returns the raw token strictly once.
   */
  async createPublicNoteShareLink(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    options?: { now?: Date; expiresInDays?: number | null }
  ): Promise<{
    shareId: string;
    shareToken: string;
    sharePath: string;
    expiresAt: string | null;
    createdAt: string;
  }> {
    const cleanProfileId = profileId.trim();
    const target = await authorizeShareLinkAuthor(ctx, unit, cleanProfileId);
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
      scope: PUBLIC_NOTES_SCOPE,
    });

    const record: ProfileShareTokenRecord = {
      tokenHash,
      shareId,
      unitId: unit.unitId,
      profileId: cleanProfileId,
      authorUserId: ctx.userId,
      authorProfileId: target.authorProfileId,
      scope: PUBLIC_NOTES_SCOPE,
      status: "ACTIVE",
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

    return {
      shareId,
      shareToken: rawToken,
      sharePath: buildShareProfilePath(unit.slug, cleanProfileId, rawToken),
      expiresAt,
      createdAt: nowIso,
    };
  }

  /**
   * Revokes a single public-note share link owned by `ctx.userId` for `profileId`.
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
   * Revokes ALL active public-note share links owned by `ctx.userId` for `profileId`.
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
   * Strictly validates a raw public-note share token against:
   * - syntax & length bounds
   * - SHA-256 hash record lookup inside `unit`'s isolated store
   * - exact `unitId`, `profileId`, and `scope === "VIEW_PROFILE_AND_ADD_NOTES"`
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
      record.scope !== PUBLIC_NOTES_SCOPE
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
        // Private profile share links strictly require the token author to still be the profile owner.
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
   *
   * Security & privacy guarantees:
   * - Never creates a fake Yet Vast Auth identity.
   * - Associates the note strictly with `tokenRecord.authorUserId`'s private notes collection.
   * - Labels contributor as `"Someone"` and distinguishes via `eventType: "ANONYMOUS_PRIVATE_COMMENT"`
   *   and `isAnonymous: true`.
   * - Enforces rate limiting (ephemeral hashed-IP bucket + persisted per-token sliding window).
   * - Sanitizes note text and enforces max length.
   * - Never stores exact IP addresses or exposes existing notes, author info, or internal IDs.
   */
  async submitAnonymousNote(params: {
    unit: UnitRecord;
    profileId: string;
    rawToken: string;
    rawMessage: string;
    honeypot?: unknown;
    ipBucketKey: string;
    userAgentHeader?: string | null;
    refererHeader?: string | null;
    clientMetadata?: AnonymousNoteClientMetadata | null;
    now?: Date;
  }): Promise<{ ok: true; submittedAt: string }> {
    const now = params.now ?? new Date();
    const nowMs = now.getTime();
    const nowIso = now.toISOString();

    // Spam trap: silently reject automated submissions filling hidden honeypot field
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

    // 1. Ephemeral per-IP & per-(IP, token) rate limit (no raw IP persisted or logged)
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

    // 2. Atomic persisted per-token sliding-window rate limit + active status re-check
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

    // 3. Determine the exact private notes AllianceRecord owned by the share-link author
    const authorUserId = tokenRecord.authorUserId;
    let mode: "private_self" | "pair" | "viewer_private" = "viewer_private";
    let actorProfileId = cleanProfileId;
    let targetOwnerUserId = "";

    if (isPrivateProfile) {
      mode = "private_self";
    } else if (seeker && tokenRecord.authorProfileId) {
      const isAuthorOwner = Boolean(
        seeker.ownerUserId && seeker.ownerUserId === authorUserId
      );
      if (!isAuthorOwner) {
        const authorProfile = await dataPlane.seekers.getSeekerById(
          tokenRecord.authorProfileId
        );
        const authorProfileValid = Boolean(
          authorProfile &&
            !authorProfile.isDeleted &&
            !isPrivateSeekerProfile(authorProfile) &&
            authorProfile.ownerUserId === authorUserId &&
            authorProfile.seekerUniqueId !== cleanProfileId
        );
        if (authorProfileValid && seeker.ownerUserId && seeker.ownerUserId !== authorUserId) {
          let targetLinked = false;
          if (isVmvSeekerPersistenceConfigured()) {
            const reg = await getVmvSeekerStore()
              .getSeekerByUserAndUnit(seeker.ownerUserId, params.unit.unitId)
              .catch(() => null);
            targetLinked = Boolean(reg && reg.status === "ACTIVE");
          }
          if (targetLinked) {
            mode = "pair";
            actorProfileId = tokenRecord.authorProfileId;
            targetOwnerUserId = seeker.ownerUserId;
          }
        }
      }
    }

    const allianceId =
      mode === "private_self"
        ? buildPrivateProfileAllianceId(params.unit.unitId, authorUserId, cleanProfileId)
        : mode === "pair"
          ? buildDeterministicAllianceId(params.unit.unitId, actorProfileId, cleanProfileId)
          : buildUnlinkedTargetAllianceId(params.unit.unitId, authorUserId, cleanProfileId);

    const deviceMetadata = buildSanitizedDeviceMetadata({
      submittedAt: nowIso,
      userAgentHeader: params.userAgentHeader,
      refererHeader: params.refererHeader,
      clientMetadata: params.clientMetadata,
    });

    const anonymousEntry: AllianceTimelineEntry = {
      entryId: generatePrefixedId("anote"),
      authorId: authorUserId, // Scopes private note visibility strictly to the link author (no fake Auth identity!)
      authorProfileId: mode === "pair" ? actorProfileId : mode === "private_self" ? cleanProfileId : null,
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

    await dataPlane.alliances.upsertAllianceAtomic({
      allianceId,
      unitId: params.unit.unitId,
      profileIdA: mode === "pair" ? actorProfileId : cleanProfileId,
      profileIdB: cleanProfileId,
      mutate: (existing) => {
        let base: AllianceRecord;
        if (existing) {
          base = existing;
        } else if (mode === "private_self") {
          base = {
            allianceId,
            recordKind: "PRIVATE_PROFILE",
            unitId: params.unit.unitId,
            pairKey: `private::${cleanProfileId}`,
            participantProfileIds: [cleanProfileId],
            participantUserIds: [authorUserId],
            orientationInitialized: false,
            senderId: authorUserId,
            receiverId: "",
            senderProfileId: cleanProfileId,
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
              profileId: cleanProfileId,
              saved: true,
              savedAt: nowIso,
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
        } else if (mode === "pair") {
          const pair = canonicalizeProfilePair(actorProfileId, cleanProfileId);
          base = {
            allianceId,
            unitId: params.unit.unitId,
            pairKey: `${pair[0]}::${pair[1]}`,
            participantProfileIds: pair,
            participantUserIds: Array.from(new Set([authorUserId, targetOwnerUserId])),
            orientationInitialized: false,
            senderId: authorUserId,
            receiverId: targetOwnerUserId,
            senderProfileId: actorProfileId,
            receiverProfileId: cleanProfileId,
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
              profileId: cleanProfileId,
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
        } else {
          base = {
            allianceId,
            recordKind: "UNLINKED_TARGET_STATE",
            unitId: params.unit.unitId,
            pairKey: `unlinked::${authorUserId}::${cleanProfileId}`,
            participantProfileIds: [cleanProfileId],
            participantUserIds: [authorUserId],
            orientationInitialized: false,
            senderId: authorUserId,
            receiverId: "",
            senderProfileId: cleanProfileId,
            receiverProfileId: cleanProfileId,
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
              profileId: cleanProfileId,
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

        return {
          alliance: {
            ...base,
            privateEntries: [...(base.privateEntries || []), anonymousEntry],
            updatedAt: nowIso,
          },
        };
      },
    });

    return { ok: true, submittedAt: nowIso };
  }

  /**
   * Streams a validated image photo strictly authorized by a valid public-note share token.
   * Never exposes PDFs or source documents, and rejects invalid/revoked tokens.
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

    const candidate = validation.data.seeker;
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
