import { getUnitDataPlane, getVmvSeekerStore, type UnitDataScope } from "@/lib/db";
import { buildUnlinkedTargetAllianceId, toAllianceViewerDto } from "@/lib/db/alliance-helpers";
import { HttpError } from "@/lib/errors";
import { ALL_BIRTH_DATES } from "@/lib/seeker/match-filters";
import { isSeekerOwner, verifiedEmail } from "@/lib/seeker/ownership";
import {
  isEligiblePrimaryProfile,
  resolveEffectivePrimaryProfileId,
} from "@/lib/seeker/primary-profile";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { toCandidateProfileCardDto } from "@/lib/seeker/profile-card";
import type { AllianceViewerDto } from "@/types/alliance";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

export interface OwnProfiles {
  /** The account's candidates that take part in matching. */
  profiles: SeekerRecord[];
  /** Profiles only their author can see. */
  privateProfiles: SeekerRecord[];
  /** The candidate the account acts for; set whenever there is an eligible one. */
  primary: SeekerRecord | null;
}

/**
 * Makes sure an account that has eligible candidates also has a primary one, and remembers the
 * choice in its registration. Failing to remember it is harmless: it is worked out again next time.
 */
async function settlePrimaryProfile(
  unitId: string,
  userId: string,
  owned: SeekerRecord[]
): Promise<string | null> {
  const registration = await getVmvSeekerStore().getSeekerByUserAndUnit(userId, unitId);
  const stored = registration?.primaryProfileId ?? null;
  const { primaryProfileId, needsPersistenceSync } = resolveEffectivePrimaryProfileId(
    owned,
    stored
  );
  if (needsPersistenceSync && registration?.status === "ACTIVE") {
    await getVmvSeekerStore()
      .setPrimaryProfile(
        { seekerId: registration.seekerId, unitId, yvUserId: userId },
        primaryProfileId,
        stored
      )
      .catch((error: unknown) => console.warn("Could not store the primary profile.", error));
  }
  return primaryProfileId;
}

const takesPartInMatching = (seeker: SeekerRecord) =>
  !isPrivateSeekerProfile(seeker) && !isDraftSeekerProfile(seeker);

/** Call after an account gained or lost a candidate. Returns the primary one from now on. */
export async function reconcilePrimaryProfile(
  unit: UnitDataScope,
  ownerUserId: string
): Promise<string | null> {
  const owned = await getUnitDataPlane(unit).seekers.listSeekersByOwner(ownerUserId, null);
  return settlePrimaryProfile(unit.unitId, ownerUserId, owned.filter(takesPartInMatching));
}

export async function loadOwnProfiles(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord
): Promise<OwnProfiles> {
  assertSignedIn(ctx);
  const owned = await getUnitDataPlane(unit).seekers.listSeekersByOwner(
    ctx.userId,
    verifiedEmail(ctx.user)
  );
  const profiles = owned.filter(takesPartInMatching);
  const primaryId = await settlePrimaryProfile(unit.unitId, ctx.userId, profiles);
  return {
    profiles,
    privateProfiles: owned.filter(
      (seeker) => isPrivateSeekerProfile(seeker) && seeker.ownerUserId === ctx.userId
    ),
    primary: profiles.find((seeker) => seeker.seekerUniqueId === primaryId) ?? null,
  };
}

/** What visitors wrote about the account's own candidates through its share links, by profile. */
async function listVisitorNotes(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  profiles: SeekerRecord[]
): Promise<Record<string, AllianceViewerDto>> {
  const { alliances } = getUnitDataPlane(unit);
  const entries = await Promise.all(
    profiles.map(async ({ seekerUniqueId }) => {
      const record = await alliances.getAllianceById(
        buildUnlinkedTargetAllianceId(unit.unitId, ctx.userId, seekerUniqueId)
      );
      const notes = record && toAllianceViewerDto(record, ctx.userId);
      return notes?.myPrivateEntries.some((entry) => entry.isAnonymous)
        ? [[seekerUniqueId, notes] as const]
        : [];
    })
  );
  return Object.fromEntries(entries.flat());
}

/** The one the account acts for comes first, and those that take no part come last. */
function toOwnCards({ profiles, primary }: OwnProfiles, unit: UnitRecord) {
  const rank = (seeker: SeekerRecord) =>
    seeker === primary ? 0 : isEligiblePrimaryProfile(seeker) ? 1 : 2;
  return [...profiles]
    .sort((a, b) => rank(a) - rank(b))
    .map((seeker) =>
      toCandidateProfileCardDto(seeker, unit, {
        audience: "owner",
        isPrimary: seeker === primary,
        contactDetailsVisible: true,
      })
    );
}

/** The account's candidates with everything their owner may see. */
export async function listOwnProfileCards(ctx: ServerAuthorizationContext, unit: UnitRecord) {
  return toOwnCards(await loadOwnProfiles(ctx, unit), unit);
}

/** The "My Profile" view: the account's candidates and what visitors wrote about them. */
export async function getOwnProfileCards(ctx: ServerAuthorizationContext, unit: UnitRecord) {
  const own = await loadOwnProfiles(ctx, unit);
  const cards = toOwnCards(own, unit);
  const primaryProfile = cards.find((card) => card.isPrimary) ?? null;
  return {
    profiles: cards,
    primaryProfileId: primaryProfile?.profileId ?? null,
    primaryProfile,
    defaultFilter: ALL_BIRTH_DATES,
    visitorNotes: await listVisitorNotes(ctx, unit, own.profiles),
  };
}

/** Chooses which of the account's candidates it acts for. */
export async function choosePrimaryProfile(
  ctx: ServerAuthorizationContext,
  unit: UnitRecord,
  rawProfileId: string
) {
  assertSignedIn(ctx);
  const profileId = rawProfileId.trim();
  if (!profileId) throw new HttpError(400, "profileId is required.", "INVALID_PROFILE_ID");

  const { seekers } = getUnitDataPlane(unit);
  const target = await seekers.getSeekerById(profileId);
  if (!target || !isInUnit(target, unit) || isPrivateSeekerProfile(target)) {
    throw new HttpError(404, "Candidate profile not found.", "PROFILE_NOT_FOUND");
  }
  if (!isSeekerOwner(target, ctx.user)) {
    throw new HttpError(
      403,
      "Forbidden: You can only designate a profile owned by your account as primary.",
      "PROFILE_OWNERSHIP_REQUIRED"
    );
  }
  if (!isEligiblePrimaryProfile(target)) {
    throw new HttpError(
      409,
      "Deleted or deactivated profiles cannot be designated as primary.",
      "PROFILE_NOT_ELIGIBLE_PRIMARY"
    );
  }
  const email = verifiedEmail(ctx.user);
  if (!target.ownerUserId && email) {
    await seekers.claimOwnerUserId(profileId, ctx.userId, email);
  }

  const registration = await getVmvSeekerStore().getSeekerByUserAndUnit(ctx.userId, unit.unitId);
  if (!registration) {
    throw new HttpError(
      403,
      "Active Seeker registration required to persist primary profile designation.",
      "SEEKER_REGISTRATION_REQUIRED"
    );
  }
  await getVmvSeekerStore().setPrimaryProfile(
    { seekerId: registration.seekerId, unitId: unit.unitId, yvUserId: ctx.userId },
    profileId
  );
  const primaryProfile = toCandidateProfileCardDto(target, unit, {
    audience: "owner",
    isPrimary: true,
    contactDetailsVisible: true,
  });
  return {
    primaryProfileId: profileId,
    primaryProfile,
    defaultFilter: ALL_BIRTH_DATES,
  };
}

export function assertSignedIn(ctx: ServerAuthorizationContext): void {
  if (!ctx.session.isValid || !ctx.userId) {
    throw new HttpError(401, "Authentication required.", "UNAUTHENTICATED");
  }
}

/** Candidates saved before there were several bureaus carry no unit id. */
export function isInUnit(seeker: SeekerRecord, unit: Pick<UnitRecord, "unitId">): boolean {
  return !seeker.unitId || seeker.unitId === unit.unitId;
}
