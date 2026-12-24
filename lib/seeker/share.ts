import { formatBirthYearMonth } from "@/lib/seeker/match-filters";
import type { CandidateProfileCardDto } from "@/types/alliance";

export interface ShareUnitContext {
  unitSlug: string;
  unitDisplayName: string;
}

export interface ProfileShareMetadata {
  profileName: string;
  birthYearMonth: string;
  unitName: string;
  relativePath: string;
}

/**
 * Builds the canonical shareable relative URL path for a VMV profile.
 * Contains strictly the public unit slug and stable immutable profile ID —
 * never credentials, tokens, owner user IDs, or internal storage paths.
 */
export function buildShareProfilePath(unitSlug: string, profileId: string): string {
  const cleanSlug = unitSlug.trim().toLowerCase();
  const cleanProfileId = profileId.trim();
  return `/${encodeURIComponent(cleanSlug)}/profile/${encodeURIComponent(cleanProfileId)}`;
}

/**
 * Builds an absolute shareable profile URL when an origin is supplied.
 */
export function buildShareProfileUrl(
  unitSlug: string,
  profileId: string,
  origin?: string | null
): string {
  const relativePath = buildShareProfilePath(unitSlug, profileId);
  const cleanOrigin = (origin || "").trim().replace(/\/+$/, "");
  if (!cleanOrigin) return relativePath;
  return `${cleanOrigin}${relativePath}`;
}

/**
 * Projects safe display metadata for the Share Profile popup.
 * Strictly contains: Profile name, DOB (year and month), Unit name, and relative path.
 */
export function buildProfileShareMetadata(
  profile: Pick<CandidateProfileCardDto, "fullName" | "birthYearMonthDisplay" | "dateOfBirth" | "profileId">,
  unit: ShareUnitContext
): ProfileShareMetadata {
  const birthYearMonth =
    profile.birthYearMonthDisplay?.trim() ||
    formatBirthYearMonth(profile.dateOfBirth) ||
    "—";
  return {
    profileName: profile.fullName,
    birthYearMonth,
    unitName: unit.unitDisplayName,
    relativePath: buildShareProfilePath(unit.unitSlug, profile.profileId),
  };
}
