import { getUnitDataPlane, getVmvSeekerStore } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { addPrivateEntries, makeTimelineEntry } from "@/lib/seeker/alliance-actions";
import { buildSanitizedDeviceMetadata } from "@/lib/seeker/device-metadata";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { mapLegacyProfileToCardDto, toCandidateProfileCardDto } from "@/lib/seeker/profile-card";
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
import { isInUnit } from "@/services/own-profiles.service";
import {
  describeRelationship,
  requireProfileAccess,
  type GrantedProfileAccess,
} from "@/services/profile-access.service";
import { readCandidatePhoto } from "@/services/seeker-file.service";
import type { AllianceTimelineEntry } from "@/types/alliance";
import type { ProfileRecord } from "@/types/profile";
import type {
  AnonymousNoteClientMetadata,
  ProfileShareLinkSummaryDto,
  ProfileShareScope,
  ProfileShareTokenRecord,
  ShareSelectedItems,
} from "@/types/profile-share";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";

const MAX_ANONYMOUS_NOTE_LENGTH = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Links of the other kind may only be opened by somebody who is signed in. */
export function scopeAllowsAnonymousNotes(scope: ProfileShareScope): boolean {
  return scope !== "VIEW_SELECTED_PROFILE";
}

const isRevoked = (link: ProfileShareTokenRecord) =>
  link.status === "REVOKED" || Boolean(link.revokedAt);
const isExpired = (link: ProfileShareTokenRecord, nowMs: number) =>
  Boolean(link.expiresAt) && Date.parse(link.expiresAt!) <= nowMs;

const expiryAfter = (days: number | null | undefined, now: Date) =>
  days ? new Date(now.getTime() + days * DAY_MS).toISOString() : null;

const linkNotFound = () => new HttpError(404, "Share link not found.", "SHARE_LINK_NOT_FOUND");

function toSummaryDto(link: ProfileShareTokenRecord): ProfileShareLinkSummaryDto {
  return {
    shareId: link.shareId,
    scope: link.scope,
    status: link.status,
    selectedItemCount:
      (link.selectedItems?.details.length ?? 0) + (link.selectedItems?.photoFileIds.length ?? 0),
    expiresAt: link.expiresAt,
    submissionCount: link.submissionCount,
    lastUsedAt: link.lastUsedAt,
    createdAt: link.createdAt,
  };
}

export interface ValidatedShareTokenContext {
  tokenRecord: ProfileShareTokenRecord;
  seeker: SeekerRecord | null;
  legacy: ProfileRecord | null;
  isPrivateProfile: boolean;
  /** Somebody who may see only the month of birth cannot pass on the full date. */
  showFullBirthDate: boolean;
}

export type ShareTokenValidationResult =
  | { ok: true; data: ValidatedShareTokenContext }
  | { ok: false; reason: "INVALID" | "REVOKED" | "EXPIRED" | "UNAVAILABLE" };

/** Links that show a chosen part of one profile to people outside the bureau. */
export class ProfileShareService {
  private requireSharingAccess(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string
  ): Promise<GrantedProfileAccess> {
    return requireProfileAccess(
      ctx,
      unit,
      profileId,
      "Forbidden: You are not authorized to share this profile."
    );
  }

  /** Keeps from the requested items only those the sharer can see themself. */
  private freezeSelection(
    access: GrantedProfileAccess,
    unit: UnitRecord,
    requested: unknown
  ): ShareSelectedItems | null {
    if (!requested) return null;
    const seesEverything = access.relation !== "member";
    const card = access.seeker
      ? toCandidateProfileCardDto(access.seeker, unit, {
          audience: seesEverything ? "owner" : "match",
          contactDetailsVisible: seesEverything,
        })
      : mapLegacyProfileToCardDto(access.legacy!, { contactDetailsVisible: seesEverything });
    return sanitizeAndFreezeSelectedItems(card, requested);
  }

  /** Stores the choice as the sharer's default. The link itself matters more, so never fails. */
  private async rememberSelection(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    selection: ShareSelectedItems,
    nowIso: string
  ): Promise<ShareProfilePreferences | null> {
    try {
      const store = getVmvSeekerStore();
      const registration = await store.getSeekerByUserAndUnit(ctx.userId, unit.unitId);
      if (registration?.status !== "ACTIVE") return null;
      const updated = await store.updateOwn(
        { seekerId: registration.seekerId, unitId: unit.unitId, yvUserId: ctx.userId },
        (current) => ({
          ...current,
          shareProfilePreferences: toPortableSharePreferences(selection, nowIso),
        })
      );
      return updated.shareProfilePreferences ?? null;
    } catch (error) {
      console.warn("Could not store the sharing preferences.", error);
      return null;
    }
  }

  private async listOwnLinks(ctx: ServerAuthorizationContext, unit: UnitRecord, profileId: string) {
    const links = await getUnitDataPlane(unit).shareTokens.listByProfile(profileId);
    return links.filter(
      (link) => link.unitId === unit.unitId && link.authorUserId === ctx.userId
    );
  }

  private async findOwnLink(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    rawShareId: string
  ): Promise<ProfileShareTokenRecord> {
    const shareId = rawShareId.trim();
    if (!shareId) throw new HttpError(400, "shareId is required.", "INVALID_SHARE_ID");
    const links = await this.listOwnLinks(ctx, unit, profileId.trim());
    const link = links.find((candidate) => candidate.shareId === shareId);
    if (!link) throw linkNotFound();
    return link;
  }

  /** The caller's links for a profile that still work. Never includes a token or its hash. */
  async listActiveShareLinks(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string
  ): Promise<ProfileShareLinkSummaryDto[]> {
    await this.requireSharingAccess(ctx, unit, profileId);
    const now = Date.now();
    return (await this.listOwnLinks(ctx, unit, profileId))
      .filter((link) => !isRevoked(link) && !isExpired(link, now))
      .map(toSummaryDto);
  }

  async getSavedSharePreferences(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord
  ): Promise<ShareProfilePreferences | null> {
    const registration = await getVmvSeekerStore().getSeekerByUserAndUnit(ctx.userId, unit.unitId);
    return registration?.shareProfilePreferences ?? null;
  }

  /** Sharing the plain address of a profile saves it for the sharer; no link is created. */
  async recordAuthorProfileShare(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    rawProfileId: string,
    now: Date = new Date()
  ): Promise<{ saved: true; autoSaved: boolean }> {
    const profileId = rawProfileId.trim();
    const access = await this.requireSharingAccess(ctx, unit, profileId);
    const autoSaved = await this.saveForAuthor(unit, {
      profileId,
      seeker: access.seeker,
      authorUserId: ctx.userId,
      authorProfileId: access.primaryProfileId,
      savedMessage: "Automatically saved this profile when sharing its link.",
      nowIso: now.toISOString(),
    });
    return { saved: true, autoSaved };
  }

  /** Makes a link. Its secret is returned this one time; only a hash of it is stored. */
  async createPublicNoteShareLink(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    rawProfileId: string,
    options: {
      now?: Date;
      /** `null` or nothing: the link works until it is revoked. */
      expiresInDays?: number | null;
      allowPublicNotes?: boolean;
      selectedItems?: unknown;
      replaceShareId?: string | null;
      savePreferences?: boolean;
    } = {}
  ) {
    const profileId = rawProfileId.trim();
    const access = await this.requireSharingAccess(ctx, unit, profileId);
    const selection = this.freezeSelection(access, unit, options.selectedItems);
    // The kind of link is part of its signature. Which details it shows is not, so those can be
    // changed later without a new address.
    const scope: ProfileShareScope =
      options.allowPublicNotes === false
        ? "VIEW_SELECTED_PROFILE"
        : "VIEW_SELECTED_PROFILE_AND_ADD_NOTES";

    const now = options.now ?? new Date();
    const nowIso = now.toISOString();
    const expiresAt = expiryAfter(options.expiresInDays, now);
    const { rawToken, tokenHash, shareId } = generateSignedProfileShareToken({
      unitId: unit.unitId,
      profileId,
      authorUserId: ctx.userId,
      scope,
    });
    await getUnitDataPlane(unit).shareTokens.createToken({
      tokenHash,
      shareId,
      unitId: unit.unitId,
      profileId,
      authorUserId: ctx.userId,
      authorProfileId: access.primaryProfileId,
      scope,
      status: "ACTIVE",
      showFullBirthDate: access.relation !== "member",
      ...(selection ? { selectedItems: selection } : {}),
      expiresAt,
      submissionCount: 0,
      recentSubmissionTimestamps: [],
      lastUsedAt: null,
      revokedAt: null,
      revokedByUserId: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    if (options.replaceShareId?.trim()) {
      const isGone = (error: unknown) => error instanceof HttpError && error.status === 404;
      await this.revokeShareLink(ctx, unit, profileId, options.replaceShareId, now).catch(
        (error: unknown) => {
          if (!isGone(error)) throw error;
        }
      );
    }
    const savedPreferences =
      options.savePreferences && selection
        ? await this.rememberSelection(ctx, unit, selection, nowIso)
        : undefined;
    const autoSaved = await this.saveForAuthor(unit, {
      profileId,
      seeker: access.seeker,
      authorUserId: ctx.userId,
      authorProfileId: access.primaryProfileId,
      savedMessage: "Automatically saved this profile when generating a share link.",
      nowIso,
    });

    return {
      shareId,
      shareToken: rawToken,
      sharePath: buildShareProfilePath(unit.slug, profileId, rawToken),
      scope,
      selectedDetails: selection?.details ?? [],
      selectedPhotoFileIds: selection?.photoFileIds ?? [],
      ...(savedPreferences !== undefined ? { savedPreferences } : {}),
      autoSaved,
      expiresAt,
      createdAt: nowIso,
    };
  }

  /** Changes what a link shows, or how long it works. Its address and kind stay the same. */
  async updateShareLinkContent(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    shareId: string,
    options: {
      /** Nothing: no change. `null`: only the name and birth date are shown. */
      selectedItems?: unknown;
      savePreferences?: boolean;
      /** Counted from now. Nothing: no change. `null`: the link works until it is revoked. */
      expiresInDays?: number | null;
      now?: Date;
    }
  ) {
    const access = await this.requireSharingAccess(ctx, unit, profileId);
    const link = await this.findOwnLink(ctx, unit, profileId, shareId);
    const selection = this.freezeSelection(access, unit, options.selectedItems);
    const now = options.now ?? new Date();
    const nowIso = now.toISOString();

    const updated = await getUnitDataPlane(unit).shareTokens.updateByTokenHashAtomic({
      tokenHash: link.tokenHash,
      mutate: (existing) => {
        if (isRevoked(existing)) {
          throw new HttpError(409, "This share link has been revoked.", "SHARE_LINK_REVOKED");
        }
        if (isExpired(existing, now.getTime())) {
          throw new HttpError(409, "This share link has expired.", "SHARE_LINK_EXPIRED");
        }
        const { selectedItems, ...unchanged } = existing;
        const shown = options.selectedItems === undefined ? selectedItems : selection;
        return {
          record: {
            ...unchanged,
            ...(shown ? { selectedItems: shown } : {}),
            expiresAt:
              options.expiresInDays === undefined
                ? existing.expiresAt
                : expiryAfter(options.expiresInDays, now),
            updatedAt: nowIso,
          },
        };
      },
    });
    if (!updated) throw linkNotFound();

    const savedPreferences =
      options.savePreferences && selection
        ? await this.rememberSelection(ctx, unit, selection, nowIso)
        : undefined;
    return {
      shareId: link.shareId,
      scope: updated.record.scope,
      selectedDetails: updated.record.selectedItems?.details ?? [],
      selectedPhotoFileIds: updated.record.selectedItems?.photoFileIds ?? [],
      ...(savedPreferences !== undefined ? { savedPreferences } : {}),
      expiresAt: updated.record.expiresAt,
      updatedAt: nowIso,
    };
  }

  /** Returns whether the link still worked until now. */
  private async revoke(
    unit: UnitRecord,
    tokenHash: string,
    userId: string,
    nowIso: string
  ): Promise<boolean> {
    const outcome = await getUnitDataPlane(unit).shareTokens.updateByTokenHashAtomic({
      tokenHash,
      mutate: (existing) =>
        isRevoked(existing)
          ? { record: existing, result: false }
          : {
              record: {
                ...existing,
                status: "REVOKED",
                revokedAt: nowIso,
                revokedByUserId: userId,
                updatedAt: nowIso,
              },
              result: true,
            },
    });
    return outcome?.result ?? false;
  }

  async revokeShareLink(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    shareId: string,
    now: Date = new Date()
  ): Promise<{ revoked: true; shareId: string }> {
    await this.requireSharingAccess(ctx, unit, profileId);
    const link = await this.findOwnLink(ctx, unit, profileId, shareId);
    await this.revoke(unit, link.tokenHash, ctx.userId, now.toISOString());
    return { revoked: true, shareId: link.shareId };
  }

  async revokeAllShareLinks(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    now: Date = new Date()
  ): Promise<{ revokedCount: number }> {
    await this.requireSharingAccess(ctx, unit, profileId);
    const links = await this.listOwnLinks(ctx, unit, profileId);
    const revoked = await Promise.all(
      links.map((link) => this.revoke(unit, link.tokenHash, ctx.userId, now.toISOString()))
    );
    return { revokedCount: revoked.filter(Boolean).length };
  }

  /** Checks a link's secret, its signature, that it still works, and that the profile exists. */
  async validateShareTokenForAccess(
    unit: UnitRecord,
    rawProfileId: string,
    rawToken: string | null | undefined,
    now: Date = new Date()
  ): Promise<ShareTokenValidationResult> {
    const refuse = (reason: "INVALID" | "REVOKED" | "EXPIRED" | "UNAVAILABLE") =>
      ({ ok: false, reason }) as const;
    if (unit.status !== "ACTIVE") return refuse("UNAVAILABLE");
    const profileId = rawProfileId.trim();
    const token = rawToken?.trim();
    if (!profileId || !token || !parseShareToken(token)) return refuse("INVALID");

    const { shareTokens, seekers, profiles } = getUnitDataPlane(unit);
    const link = await shareTokens.getByTokenHash(hashShareToken(token));
    if (
      !link ||
      link.unitId !== unit.unitId ||
      link.profileId !== profileId ||
      !verifyShareTokenSignature(token, link)
    ) {
      return refuse("INVALID");
    }
    if (isRevoked(link)) return refuse("REVOKED");
    if (isExpired(link, now.getTime())) return refuse("EXPIRED");

    const seeker = await seekers.getSeekerById(profileId);
    if (seeker) {
      const isAuthorOwner = Boolean(seeker.ownerUserId) && seeker.ownerUserId === link.authorUserId;
      const isPrivateProfile = isPrivateSeekerProfile(seeker);
      if (isPrivateProfile && !isAuthorOwner) return refuse("INVALID");
      if (
        !isInUnit(seeker, unit) ||
        isDraftSeekerProfile(seeker) ||
        (seeker.status === "IGNORED" && !isAuthorOwner)
      ) {
        return refuse("UNAVAILABLE");
      }
      return {
        ok: true,
        data: {
          tokenRecord: link,
          seeker,
          legacy: null,
          isPrivateProfile,
          showFullBirthDate: link.showFullBirthDate ?? isAuthorOwner,
        },
      };
    }

    const legacy = await profiles.getProfileById(profileId);
    const isAuthorOwner =
      Boolean(legacy?.createdByUserId) && legacy?.createdByUserId === link.authorUserId;
    if (
      !legacy ||
      legacy.isDeleted ||
      legacy.isTestProfile ||
      (legacy.status !== "VERIFIED" && !isAuthorOwner)
    ) {
      return refuse("UNAVAILABLE");
    }
    return {
      ok: true,
      data: {
        tokenRecord: link,
        seeker: null,
        legacy,
        isPrivateProfile: false,
        showFullBirthDate: true,
      },
    };
  }

  /** Adds a note from somebody without an account. Only the person who made the link sees it. */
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
    const { unit } = params;
    const now = params.now ?? new Date();
    const nowIso = now.toISOString();
    // People never see this field; only programs that fill in every form do.
    if (typeof params.honeypot === "string" && params.honeypot.trim()) {
      throw new HttpError(400, "Unable to submit note.", "SPAM_REJECTED");
    }
    const message = sanitizeAnonymousNoteMessage(params.rawMessage);
    if (!message) throw new HttpError(400, "Note text cannot be empty.", "EMPTY_NOTE");
    if (message.length > MAX_ANONYMOUS_NOTE_LENGTH) {
      throw new HttpError(
        400,
        `Note must be ${MAX_ANONYMOUS_NOTE_LENGTH} characters or fewer.`,
        "NOTE_TOO_LONG"
      );
    }

    const profileId = params.profileId.trim();
    const validation = await this.validateShareTokenForAccess(
      unit,
      profileId,
      params.rawToken,
      now
    );
    if (!validation.ok) throw noteRefused(validation.reason);
    const { tokenRecord: link, seeker } = validation.data;
    if (!scopeAllowsAnonymousNotes(link.scope)) {
      throw new HttpError(
        403,
        "This share link is view-only and does not permit adding notes.",
        "SHARE_SCOPE_READ_ONLY"
      );
    }
    const visitorLimit = checkAndRecordAnonymousNoteIpRateLimit({
      ipBucketKey: params.ipBucketKey,
      tokenHash: link.tokenHash,
      nowMs: now.getTime(),
    });
    if (!visitorLimit.allowed) {
      throw new HttpError(
        429,
        "Too many notes submitted recently. Please try again later.",
        "RATE_LIMITED",
        { retryAfterSeconds: visitorLimit.retryAfterSeconds }
      );
    }

    const counted = await getUnitDataPlane(unit).shareTokens.updateByTokenHashAtomic({
      tokenHash: link.tokenHash,
      mutate: (existing) => {
        if (isRevoked(existing)) throw noteRefused("REVOKED");
        const windowStart = now.getTime() - ANON_NOTE_TOKEN_WINDOW_MS;
        const recent = existing.recentSubmissionTimestamps.filter(
          (time) => Date.parse(time) >= windowStart
        );
        if (recent.length >= ANON_NOTE_TOKEN_MAX) {
          throw new HttpError(
            429,
            "This share link has reached its hourly note limit. Please try again later.",
            "RATE_LIMITED"
          );
        }
        return {
          record: {
            ...existing,
            submissionCount: existing.submissionCount + 1,
            recentSubmissionTimestamps: [...recent, nowIso],
            lastUsedAt: nowIso,
            updatedAt: nowIso,
          },
        };
      },
    });
    if (!counted) throw noteRefused("INVALID");

    await this.saveForAuthor(unit, {
      profileId,
      seeker,
      authorUserId: link.authorUserId,
      authorProfileId: link.authorProfileId,
      savedMessage:
        "Automatically saved this profile when a note was submitted through your share link.",
      nowIso,
      note: {
        ...makeTimelineEntry({
          authorId: link.authorUserId,
          authorProfileId: null,
          visibility: "PRIVATE",
          eventType: "ANONYMOUS_PRIVATE_COMMENT",
          message,
          nowIso,
        }),
        isAnonymous: true,
        contributorLabel: "Someone",
        source: "PUBLIC_SHARE_LINK",
        deviceMetadata: buildSanitizedDeviceMetadata({
          submittedAt: nowIso,
          userAgentHeader: params.userAgentHeader,
          refererHeader: params.refererHeader,
          observedIpAddress: params.observedIpAddress,
          ipSource: params.ipSource,
          clientMetadata: params.clientMetadata,
        }),
        metadata: { shareId: link.shareId },
      },
    });
    return { ok: true, submittedAt: nowIso };
  }

  /** Saves a profile for whoever shared it, and files a visitor's note with it. */
  private async saveForAuthor(
    unit: UnitRecord,
    params: {
      profileId: string;
      seeker: SeekerRecord | null;
      authorUserId: string;
      authorProfileId: string | null;
      savedMessage: string;
      nowIso: string;
      note?: AllianceTimelineEntry;
    }
  ): Promise<boolean> {
    const { profileId, seeker, authorUserId, authorProfileId, nowIso } = params;
    const { seekers, alliances } = getUnitDataPlane(unit);
    // The link may be older than a change of owner, so check whose candidate it was made for.
    const authorProfile = authorProfileId ? await seekers.getSeekerById(authorProfileId) : null;
    const isStillAuthors =
      authorProfile?.ownerUserId === authorUserId && !isPrivateSeekerProfile(authorProfile);
    const blank = await describeRelationship(
      unit,
      { userId: authorUserId, actorProfileId: isStillAuthors ? authorProfileId : null },
      { profileId, seeker },
      nowIso
    );
    const outcome = await alliances.upsertAllianceAtomic({
      allianceId: blank.allianceId,
      mutate: (existing) => {
        const { alliance, autoSaved } = addPrivateEntries(existing ?? blank, {
          userId: authorUserId,
          entries: params.note ? [params.note] : [],
          savedMessage: params.savedMessage,
          nowIso,
        });
        return { alliance, result: autoSaved };
      },
    });
    return outcome.result ?? false;
  }

  /** A photo the sharer chose. Any other photo, and every document, stays out of reach. */
  async getSharedPhotoContentByToken(
    unit: UnitRecord,
    profileId: string,
    fileId: string,
    rawToken: string | null | undefined,
    viewer: { isSignedIn: boolean }
  ): Promise<{ buffer: Buffer; contentType: string; originalFileName: string }> {
    const validation = await this.validateShareTokenForAccess(unit, profileId, rawToken);
    if (!validation.ok || !validation.data.seeker) {
      throw new HttpError(404, "Photo not found.", "SHARE_PHOTO_DENIED");
    }
    const { tokenRecord: link, seeker } = validation.data;
    if (!viewer.isSignedIn && !scopeAllowsAnonymousNotes(link.scope)) {
      throw new HttpError(401, "Sign in to see this photo.", "UNAUTHENTICATED");
    }
    if (!link.selectedItems?.photoFileIds.includes(fileId)) {
      throw new HttpError(404, "Photo not found.", "SHARE_PHOTO_NOT_SELECTED");
    }
    return readCandidatePhoto(seeker, fileId, unit);
  }
}

function noteRefused(reason: "INVALID" | "REVOKED" | "EXPIRED" | "UNAVAILABLE"): HttpError {
  switch (reason) {
    case "REVOKED":
      return new HttpError(
        403,
        "This share link has been revoked and can no longer accept notes.",
        "SHARE_TOKEN_REVOKED"
      );
    case "EXPIRED":
      return new HttpError(403, "This share link has expired.", "SHARE_TOKEN_EXPIRED");
    default:
      return new HttpError(
        reason === "UNAVAILABLE" ? 404 : 403,
        "Invalid or unauthorized share link.",
        "SHARE_TOKEN_INVALID"
      );
  }
}

export const profileShareService = new ProfileShareService();
