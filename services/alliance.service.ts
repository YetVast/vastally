import { getUnitDataPlane } from "@/lib/db";
import {
  isUserParticipantInAlliance,
  projectAllianceForParticipant,
  projectPrivateEntriesForAuthor,
  toAllianceViewerDto,
} from "@/lib/db/alliance-helpers";
import { HttpError } from "@/lib/errors";
import {
  addPrivateEntries,
  applyAllianceAction,
  makeTimelineEntry,
} from "@/lib/seeker/alliance-actions";
import { isSeekerOwner } from "@/lib/seeker/ownership";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { hasUsableContactDetails, toCandidateProfileCardDto } from "@/lib/seeker/profile-card";
import { assertSignedIn, isInUnit } from "@/services/own-profiles.service";
import { describeRelationship, requireProfileAccess } from "@/services/profile-access.service";
import type {
  AllianceActionType,
  AllianceRecord,
  AllianceTimelineEntry,
  AllianceViewerDto,
  CandidateProfileCardDto,
} from "@/types/alliance";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

const MAX_PRIVATE_COMMENT_LENGTH = 1000;
const AUTO_SAVED_MESSAGE = "Automatically saved this profile when adding a private note.";

interface SavedNote {
  allianceId: string;
  alliance: AllianceViewerDto;
  comment: AllianceTimelineEntry;
  comments: AllianceTimelineEntry[];
  /** The note also put the profile among the author's saved ones. */
  autoSaved: boolean;
}

function cleanComment(rawMessage: string): string {
  const message = rawMessage.trim();
  if (!message) throw new HttpError(400, "Comment text cannot be empty.", "EMPTY_COMMENT");
  if (message.length > MAX_PRIVATE_COMMENT_LENGTH) {
    throw new HttpError(
      400,
      `Comment must be ${MAX_PRIVATE_COMMENT_LENGTH} characters or fewer.`,
      "COMMENT_TOO_LONG"
    );
  }
  return message;
}

const allianceNotFound = () => new HttpError(404, "Alliance record not found.");

function assertParticipant(record: AllianceRecord, unit: UnitRecord, userId: string): void {
  if (record.unitId !== unit.unitId) throw allianceNotFound();
  if (!isUserParticipantInAlliance(record, userId)) {
    throw new HttpError(
      403,
      "Forbidden: You are not a participant in this Alliance.",
      "ALLIANCE_ACCESS_DENIED"
    );
  }
  // The other side's private activity must not be noticeable, not even through this answer.
  if (!toAllianceViewerDto(record, userId)) throw allianceNotFound();
}

/** Interest, contact, saved and hidden profiles, and private notes. */
export class AllianceService {
  /**
   * Carries out one action of the caller's candidate on another candidate. Who takes part is
   * worked out here, never taken from the request.
   */
  async performAction(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    params: {
      action: AllianceActionType;
      actorProfileId: string;
      targetProfileId: string;
      now?: Date;
    }
  ): Promise<{ alliance: AllianceViewerDto; targetProfile: CandidateProfileCardDto }> {
    assertSignedIn(ctx);
    const { action } = params;
    const actorProfileId = params.actorProfileId.trim();
    const targetProfileId = params.targetProfileId.trim();
    if (!actorProfileId || !targetProfileId) {
      throw new HttpError(
        400,
        "actorProfileId and targetProfileId are required.",
        "INVALID_PROFILE_IDS"
      );
    }
    const { seekers, alliances } = getUnitDataPlane(unit);
    const target = await seekers.getSeekerById(targetProfileId);

    let actor: SeekerRecord;
    if (target && isInUnit(target, unit) && isPrivateSeekerProfile(target)) {
      const isAuthor = target.ownerUserId === ctx.userId;
      if (!isAuthor || !["UNSAVE", "HIDE", "UNHIDE"].includes(action)) throw targetNotFound();
      actor = target;
    } else {
      if (actorProfileId === targetProfileId) {
        throw new HttpError(
          400,
          "Cannot create an Alliance between a profile and itself.",
          "SELF_ALLIANCE_FORBIDDEN"
        );
      }
      actor = assertUsableActor(await seekers.getSeekerById(actorProfileId), ctx, unit);
      assertUsableTarget(target, ctx, unit);
      if (action === "SEND_INTEREST" && actor.profileType === target.profileType) {
        throw new HttpError(
          400,
          "Interest can only be sent to an opposite profile type.",
          "PROFILE_TYPE_MISMATCH"
        );
      }
    }

    const nowIso = (params.now ?? new Date()).toISOString();
    const isOwnPrivateProfile = actor === target;
    const blank = await describeRelationship(
      unit,
      { userId: ctx.userId, actorProfileId: actor.seekerUniqueId },
      { profileId: targetProfileId, seeker: target },
      nowIso
    );
    const hasContactDetails = hasUsableContactDetails(target);
    const { alliance } = await alliances.upsertAllianceAtomic({
      allianceId: blank.allianceId,
      mutate: (existing) => ({
        alliance: applyAllianceAction(existing ?? blank, {
          action,
          userId: ctx.userId,
          actor: { profileId: actor.seekerUniqueId, fullName: actor.fullName },
          target: { fullName: target.fullName, hasContactDetails },
          nowIso,
        }),
      }),
    });

    return {
      alliance: projectAllianceForParticipant(alliance, ctx.userId)!,
      targetProfile: isOwnPrivateProfile
        ? toCandidateProfileCardDto(target, unit, {
            audience: "owner",
            isPrimary: false,
            contactDetailsVisible: true,
          })
        : toCandidateProfileCardDto(target, unit, {
            audience: "match",
            contactDetailsVisible: alliance.contactEnabled,
            hasLinkedAccount: alliance.recordKind === "PAIR_ALLIANCE",
            hasAvailableContactInfo: hasContactDetails,
          }),
    };
  }

  /** Adds a note only its author can read, and saves the profile for them. */
  async addPrivateComment(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string,
    rawMessage: string,
    now: Date = new Date()
  ): Promise<SavedNote> {
    assertSignedIn(ctx);
    const comment = this.makeComment(ctx, rawMessage, now);
    const outcome = await getUnitDataPlane(unit).alliances.updateAllianceByIdAtomic({
      allianceId: allianceId.trim(),
      mutate: (existing) => {
        assertParticipant(existing, unit, ctx.userId);
        return this.appendComment(existing, ctx, comment);
      },
    });
    if (!outcome) throw allianceNotFound();
    return this.toSavedNote(outcome.alliance, ctx, comment, Boolean(outcome.result));
  }

  /** The same for a profile the caller may see but has no record with yet. */
  async addPrivateNoteForProfile(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    profileId: string,
    rawMessage: string,
    now: Date = new Date()
  ): Promise<SavedNote> {
    assertSignedIn(ctx);
    const comment = this.makeComment(ctx, rawMessage, now);
    const access = await requireProfileAccess(
      ctx,
      unit,
      profileId,
      "Forbidden: You are not authorized to add notes to this profile."
    );
    const blank = await describeRelationship(
      unit,
      { userId: ctx.userId, actorProfileId: access.primaryProfileId },
      { profileId: profileId.trim(), seeker: access.seeker },
      comment.createdAt
    );
    const outcome = await getUnitDataPlane(unit).alliances.upsertAllianceAtomic({
      allianceId: blank.allianceId,
      mutate: (existing) => this.appendComment(existing ?? blank, ctx, comment),
    });
    return this.toSavedNote(outcome.alliance, ctx, comment, Boolean(outcome.result));
  }

  updatePrivateComment(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string,
    entryId: string,
    rawMessage: string
  ) {
    const message = cleanComment(rawMessage);
    const editedAt = new Date().toISOString();
    return this.changeComment(ctx, unit, allianceId, entryId, (entry) =>
      entry.eventType === "PRIVATE_COMMENT"
        ? [{ ...entry, message, metadata: { ...entry.metadata, editedAt } }]
        : null
    );
  }

  async deletePrivateComment(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string,
    entryId: string
  ) {
    const { comments } = await this.changeComment(ctx, unit, allianceId, entryId, (entry) =>
      ["PRIVATE_COMMENT", "ANONYMOUS_PRIVATE_COMMENT"].includes(entry.eventType) ? [] : null
    );
    return { allianceId: allianceId.trim(), deleted: true as const, comments };
  }

  /** `change` returns what replaces the entry, or `null` when it may not be changed. */
  private async changeComment(
    ctx: ServerAuthorizationContext,
    unit: UnitRecord,
    allianceId: string,
    entryId: string,
    change: (entry: AllianceTimelineEntry) => AllianceTimelineEntry[] | null
  ) {
    assertSignedIn(ctx);
    const outcome = await getUnitDataPlane(unit).alliances.updateAllianceByIdAtomic({
      allianceId: allianceId.trim(),
      mutate: (existing) => {
        assertParticipant(existing, unit, ctx.userId);
        const index = existing.privateEntries.findIndex(
          (entry) =>
            entry.entryId === entryId &&
            entry.visibility === "PRIVATE" &&
            entry.authorId === ctx.userId
        );
        const replacement = index < 0 ? null : change(existing.privateEntries[index]!);
        if (!replacement) throw new HttpError(404, "Private comment not found.");
        return {
          alliance: {
            ...existing,
            privateEntries: existing.privateEntries.toSpliced(index, 1, ...replacement),
            updatedAt: new Date().toISOString(),
          },
        };
      },
    });
    if (!outcome) throw allianceNotFound();
    const comments = projectPrivateEntriesForAuthor(outcome.alliance, ctx.userId);
    return {
      allianceId: outcome.alliance.allianceId,
      comment: comments.find((entry) => entry.entryId === entryId),
      comments,
    };
  }

  private makeComment(ctx: ServerAuthorizationContext, rawMessage: string, now: Date) {
    return makeTimelineEntry({
      authorId: ctx.userId,
      authorProfileId: null,
      visibility: "PRIVATE",
      eventType: "PRIVATE_COMMENT",
      message: cleanComment(rawMessage),
      nowIso: now.toISOString(),
    });
  }

  private appendComment(
    record: AllianceRecord,
    ctx: ServerAuthorizationContext,
    comment: AllianceTimelineEntry
  ) {
    const { alliance, autoSaved } = addPrivateEntries(record, {
      userId: ctx.userId,
      entries: [comment],
      savedMessage: AUTO_SAVED_MESSAGE,
      nowIso: comment.createdAt,
    });
    return { alliance, result: autoSaved };
  }

  private toSavedNote(
    record: AllianceRecord,
    ctx: ServerAuthorizationContext,
    { entryId }: AllianceTimelineEntry,
    autoSaved: boolean
  ): SavedNote {
    const alliance = projectAllianceForParticipant(record, ctx.userId)!;
    const comments = alliance.myPrivateEntries;
    return {
      allianceId: record.allianceId,
      alliance,
      comment: comments.find((entry) => entry.entryId === entryId)!,
      comments,
      autoSaved,
    };
  }

  /** Members who asked the bureau for the contact details of a family without an account. */
  async listContactRequests(unit: UnitRecord): Promise<ContactRequestDto[]> {
    const { alliances, seekers } = getUnitDataPlane(unit);
    const waiting = (await alliances.listContactRequests()).filter(
      (record) => record.unitId === unit.unitId
    );
    const requests = await Promise.all(
      waiting.map(async (record): Promise<ContactRequestDto | null> => {
        const [requester, candidate] = await Promise.all([
          seekers.getSeekerById(record.contactedByProfileId || record.senderProfileId),
          seekers.getSeekerById(record.receiverProfileId),
        ]);
        if (!candidate || isPrivateSeekerProfile(candidate)) return null;
        return {
          requestId: record.allianceId,
          requestedAt: record.contactedAt ?? record.updatedAt,
          requestedBy: {
            profileId: requester?.seekerUniqueId ?? null,
            fullName: requester?.fullName ?? "A member",
          },
          candidate: {
            profileId: candidate.seekerUniqueId,
            fullName: candidate.fullName,
          },
        };
      })
    );
    return requests
      .filter((request) => request !== null)
      .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  }

  /** The bureau shares the contact details with the member who asked, or declines. */
  async answerContactRequest(
    unit: UnitRecord,
    requestId: string,
    decision: "SHARE" | "DECLINE",
    now: Date = new Date()
  ): Promise<void> {
    const nowIso = now.toISOString();
    const outcome = await getUnitDataPlane(unit).alliances.updateAllianceByIdAtomic({
      allianceId: requestId,
      mutate: (existing) => {
        const isWaiting =
          existing.unitId === unit.unitId &&
          existing.recordKind === "UNLINKED_TARGET_STATE" &&
          existing.contacted &&
          !existing.contactEnabled;
        if (!isWaiting) throw requestNotFound();
        const answer =
          decision === "SHARE"
            ? { contactEnabled: true, contactEnabledAt: nowIso }
            : { contacted: false, contactedAt: null };
        return {
          alliance: {
            ...existing,
            ...answer,
            privateEntries: [
              ...existing.privateEntries,
              makeTimelineEntry({
                authorId: existing.senderId,
                authorProfileId: null,
                visibility: "PRIVATE",
                eventType: "CONTACTED",
                message:
                  decision === "SHARE"
                    ? "The bureau shared the contact details with you."
                    : "The bureau could not share the contact details.",
                nowIso,
              }),
            ],
            updatedAt: nowIso,
          },
        };
      },
    });
    if (!outcome) throw requestNotFound();
  }
}

export interface ContactRequestDto {
  requestId: string;
  requestedAt: string;
  requestedBy: { profileId: string | null; fullName: string };
  candidate: { profileId: string; fullName: string };
}

const requestNotFound = () =>
  new HttpError(404, "This contact request was already answered.", "CONTACT_REQUEST_NOT_FOUND");

const targetNotFound = () =>
  new HttpError(404, "Target candidate profile not found.", "TARGET_PROFILE_NOT_FOUND");

function assertUsableActor(
  actor: SeekerRecord | null,
  ctx: ServerAuthorizationContext,
  unit: UnitRecord
): SeekerRecord {
  if (!actor || !isInUnit(actor, unit)) {
    throw new HttpError(404, "Actor candidate profile not found.", "ACTOR_PROFILE_NOT_FOUND");
  }
  if (!isSeekerOwner(actor, ctx.user)) {
    throw new HttpError(
      403,
      "Forbidden: You do not own the acting candidate profile.",
      "ACTOR_PROFILE_OWNERSHIP_DENIED"
    );
  }
  if (isPrivateSeekerProfile(actor)) {
    throw new HttpError(
      400,
      "Private profiles cannot participate in external matching or pair alliances.",
      "PRIVATE_PROFILE_MATCH_FORBIDDEN"
    );
  }
  if (isDraftSeekerProfile(actor)) {
    throw new HttpError(
      400,
      "Draft profiles must be reviewed and saved before participating in matching.",
      "DRAFT_PROFILE_MATCH_FORBIDDEN"
    );
  }
  if (actor.status === "IGNORED") {
    throw new HttpError(
      409,
      "Deactivated profiles cannot participate in Alliance actions.",
      "ACTOR_PROFILE_INACTIVE"
    );
  }
  return actor;
}

function assertUsableTarget(
  target: SeekerRecord | null,
  ctx: ServerAuthorizationContext,
  unit: UnitRecord
): asserts target is SeekerRecord {
  if (!target || !isInUnit(target, unit) || isDraftSeekerProfile(target)) throw targetNotFound();
  if (isSeekerOwner(target, ctx.user)) {
    throw new HttpError(
      400,
      "Cannot perform match actions against your own account's candidate profile.",
      "OWN_PROFILE_MATCH_FORBIDDEN"
    );
  }
  if (target.status === "IGNORED") {
    throw new HttpError(
      409,
      "Target candidate profile is no longer active.",
      "TARGET_PROFILE_INACTIVE"
    );
  }
}

export const allianceService = new AllianceService();
