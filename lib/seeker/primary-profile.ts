import type { SeekerRecord } from "@/types/seeker";
import { isPrivateSeekerProfile } from "@/lib/seeker/profile";

/**
 * Returns whether a candidate profile is eligible to be designated as primary.
 * Deleted, deactivated (`IGNORED`), and private user-only profiles cannot hold primary.
 */
export function isEligiblePrimaryProfile(
  profile: Pick<SeekerRecord, "isDeleted" | "status" | "visibility" | "creationSource">
): boolean {
  return (
    !profile.isDeleted &&
    profile.status !== "IGNORED" &&
    profile.status !== "PRIVATE" &&
    profile.status !== "DRAFT" &&
    !isPrivateSeekerProfile(profile)
  );
}

/**
 * Pure deterministic reconciliation for an account's primary candidate profile.
 * Guarantees:
 * - If at least one eligible active profile exists, exactly ONE profile ID is returned.
 * - Preserves `currentPrimaryProfileId` when it still belongs to the account and is eligible.
 * - Otherwise picks the earliest created eligible profile (tie-broken by `seekerUniqueId`).
 * - Returns `null` when the account owns zero eligible profiles.
 */
export function resolveEffectivePrimaryProfileId(
  ownedProfiles: SeekerRecord[],
  currentPrimaryProfileId?: string | null
): { primaryProfileId: string | null; needsPersistenceSync: boolean } {
  const eligible = ownedProfiles
    .filter(isEligiblePrimaryProfile)
    .sort((a, b) => {
      const tA = Date.parse(a.createdAt || "") || 0;
      const tB = Date.parse(b.createdAt || "") || 0;
      if (tA !== tB) return tA - tB;
      return a.seekerUniqueId.localeCompare(b.seekerUniqueId);
    });

  if (eligible.length === 0) {
    return {
      primaryProfileId: null,
      needsPersistenceSync: Boolean(currentPrimaryProfileId),
    };
  }

  if (
    currentPrimaryProfileId &&
    eligible.some((p) => p.seekerUniqueId === currentPrimaryProfileId)
  ) {
    return {
      primaryProfileId: currentPrimaryProfileId,
      needsPersistenceSync: false,
    };
  }

  return {
    primaryProfileId: eligible[0]!.seekerUniqueId,
    needsPersistenceSync: true,
  };
}
