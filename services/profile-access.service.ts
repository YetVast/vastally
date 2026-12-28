import { getUnitDataPlane, getVmvSeekerStore } from "@/lib/db";
import {
  buildDeterministicAllianceId,
  buildPrivateProfileAllianceId,
  buildUnlinkedTargetAllianceId,
  newAllianceRecord,
  toAllianceViewerDto,
} from "@/lib/db/alliance-helpers";
import { HttpError } from "@/lib/errors";
import { isSeekerOwner } from "@/lib/seeker/ownership";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { isInUnit, loadOwnProfiles } from "@/services/own-profiles.service";
import { hasAdminPrecedenceForUnit } from "@/services/vmv-seeker.service";
import type { AllianceRecord, AllianceViewerDto } from "@/types/alliance";
import type { ProfileRecord } from "@/types/profile";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

export type AccessRefusal =
  | "UNAUTHENTICATED"
  | "UNIT_UNAVAILABLE"
  | "NOT_FOUND"
  /** It exists, but this person must not learn that. */
  | "HIDDEN"
  | "ACCESS_DENIED";

export interface GrantedProfileAccess {
  ok: true;
  /**
   * - `author`: wrote this private profile; nobody else can see it, not even admins.
   * - `owner`: the family's account.
   * - `admin`: the bureau.
   * - `member`: another member whose candidate could be a match.
   */
  relation: "author" | "owner" | "admin" | "member";
  seeker: SeekerRecord | null;
  /** Set instead of `seeker` for records from the older `profiles` collection. */
  legacy: ProfileRecord | null;
  /** The candidate a `member` acts for. */
  primaryProfileId: string | null;
  /** The viewer's own notes, saved state and shared interest, if there are any. */
  alliance: AllianceViewerDto | null;
}

export type ProfileAccess = GrantedProfileAccess | { ok: false; reason: AccessRefusal };

const refuse = (reason: AccessRefusal) => ({ ok: false, reason }) as const;

/**
 * The one place that decides who may see a profile. Viewing, sharing, writing notes and loading
 * photos all ask here, so they cannot disagree.
 */
export async function resolveProfileAccess(
  ctx: ServerAuthorizationContext | null,
  unit: UnitRecord,
  rawProfileId: string
): Promise<ProfileAccess> {
  if (!ctx?.session.isValid || !ctx.userId) return refuse("UNAUTHENTICATED");
  if (unit.status !== "ACTIVE" && ctx.platformRole !== "VMV_ADMIN") {
    return refuse("UNIT_UNAVAILABLE");
  }
  const isAdmin = hasAdminPrecedenceForUnit(ctx, unit);
  if (ctx.platformRole === "UNIT_ADMIN" && !isAdmin) return refuse("ACCESS_DENIED");
  const profileId = rawProfileId.trim();
  if (!profileId) return refuse("NOT_FOUND");

  const { seekers, profiles, alliances } = getUnitDataPlane(unit);
  const { unitId } = unit;
  const loadOwnRecord = async (allianceId: string, viewerProfileId?: string) => {
    const record = await alliances.getAllianceById(allianceId);
    return record && record.unitId === unitId
      ? toAllianceViewerDto(record, ctx.userId, viewerProfileId)
      : null;
  };
  const loadUnlinkedRecord = () =>
    loadOwnRecord(buildUnlinkedTargetAllianceId(unitId, ctx.userId, profileId));
  const grant = (
    relation: GrantedProfileAccess["relation"],
    details: Partial<GrantedProfileAccess>
  ): GrantedProfileAccess => ({
    ok: true,
    relation,
    seeker: null,
    legacy: null,
    primaryProfileId: null,
    alliance: null,
    ...details,
  });

  const seeker = await seekers.getSeekerById(profileId);
  if (!seeker) {
    const legacy = await profiles.getProfileById(profileId);
    if (!legacy || legacy.isDeleted || legacy.isTestProfile) return refuse("NOT_FOUND");
    const isOwner = Boolean(legacy.createdByUserId) && legacy.createdByUserId === ctx.userId;
    if (legacy.status !== "VERIFIED" && !isOwner && !isAdmin) return refuse("HIDDEN");
    return grant(isAdmin ? "admin" : isOwner ? "owner" : "member", {
      legacy,
      alliance: await loadUnlinkedRecord(),
    });
  }

  if (!isInUnit(seeker, unit)) return refuse("NOT_FOUND");
  if (isPrivateSeekerProfile(seeker)) {
    if (!seeker.ownerUserId || seeker.ownerUserId !== ctx.userId) return refuse("HIDDEN");
    return grant("author", {
      seeker,
      alliance: await loadOwnRecord(
        buildPrivateProfileAllianceId(unitId, ctx.userId, profileId),
        profileId
      ),
    });
  }
  if (isSeekerOwner(seeker, ctx.user)) {
    return grant("owner", { seeker, alliance: await loadUnlinkedRecord() });
  }
  if (isAdmin) return grant("admin", { seeker, alliance: await loadUnlinkedRecord() });
  if (seeker.status === "IGNORED" || isDraftSeekerProfile(seeker)) return refuse("HIDDEN");

  const { primary } = await loadOwnProfiles(ctx, unit);
  const primaryProfileId = primary?.seekerUniqueId ?? null;
  const alliance =
    (primaryProfileId &&
      (await loadOwnRecord(
        buildDeterministicAllianceId(unitId, primaryProfileId, profileId),
        primaryProfileId
      ))) ||
    (await loadUnlinkedRecord());
  const couldMatch = primary !== null && primary.profileType !== seeker.profileType;
  if (!couldMatch && !alliance) return refuse("ACCESS_DENIED");
  return grant("member", { seeker, primaryProfileId, alliance });
}

/** Like {@link resolveProfileAccess}, but answers a refusal with the matching HTTP error. */
export async function requireProfileAccess(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  profileId: string,
  deniedMessage = "Forbidden: Access denied."
): Promise<GrantedProfileAccess> {
  const access = await resolveProfileAccess(ctx, unit, profileId);
  if (access.ok) return access;
  switch (access.reason) {
    case "UNAUTHENTICATED":
      throw new HttpError(401, "Authentication required.", "UNAUTHENTICATED");
    case "UNIT_UNAVAILABLE":
      throw new HttpError(403, "Unit is currently unavailable.", "UNIT_UNAVAILABLE");
    case "ACCESS_DENIED":
      throw new HttpError(403, deniedMessage, "PROFILE_ACCESS_DENIED");
    default:
      throw new HttpError(404, "Profile not found.", "PROFILE_NOT_FOUND");
  }
}

/** The account behind a candidate, if it is an active member of this bureau. */
export async function findLinkedMemberId(
  seeker: SeekerRecord,
  unit: UnitRecord
): Promise<string | null> {
  const ownerUserId = seeker.ownerUserId?.trim();
  if (!ownerUserId) return null;
  const registration = await getVmvSeekerStore().getSeekerByUserAndUnit(ownerUserId, unit.unitId);
  return registration?.status === "ACTIVE" ? registration.yvUserId : null;
}

/**
 * The still empty record that would hold what one person does with a profile. Use it only when no
 * record with its id exists yet. Two members share one record; anything else belongs to the
 * person alone.
 */
export async function describeRelationship(
  unit: UnitRecord,
  person: { userId: string; actorProfileId: string | null },
  target: { profileId: string; seeker: SeekerRecord | null },
  nowIso: string
): Promise<AllianceRecord> {
  const { unitId } = unit;
  const { userId, actorProfileId } = person;
  const { profileId, seeker } = target;

  if (seeker && isPrivateSeekerProfile(seeker)) {
    return newAllianceRecord(
      {
        allianceId: buildPrivateProfileAllianceId(unitId, userId, profileId),
        recordKind: "PRIVATE_PROFILE",
        unitId,
        senderId: userId,
        senderProfileId: profileId,
      },
      nowIso
    );
  }

  const linkedUserId =
    seeker && actorProfileId && actorProfileId !== profileId
      ? await findLinkedMemberId(seeker, unit)
      : null;
  if (actorProfileId && linkedUserId && linkedUserId !== userId) {
    return newAllianceRecord(
      {
        allianceId: buildDeterministicAllianceId(unitId, actorProfileId, profileId),
        unitId,
        senderId: userId,
        senderProfileId: actorProfileId,
        receiverId: linkedUserId,
        receiverProfileId: profileId,
      },
      nowIso
    );
  }
  return newAllianceRecord(
    {
      allianceId: buildUnlinkedTargetAllianceId(unitId, userId, profileId),
      recordKind: "UNLINKED_TARGET_STATE",
      unitId,
      senderId: userId,
      senderProfileId: actorProfileId ?? profileId,
      receiverProfileId: profileId,
    },
    nowIso
  );
}
