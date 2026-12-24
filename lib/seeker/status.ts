/**
 * Single source of truth for canonical VMV profile statuses.
 *
 * Permitted values:
 * - VERIFIED: Approved profile
 * - UNVERIFIED: Awaiting verification or not yet verified (replaces legacy PENDING / PENDING_REVIEW)
 * - IGNORED: Excluded by UnitAdmin
 * - PRIVATE: Private profile created by a user (never carries a moderation status)
 */

export type ModerationProfileStatus = "VERIFIED" | "UNVERIFIED" | "IGNORED";
export type CanonicalProfileStatus = ModerationProfileStatus | "PRIVATE";

export function normalizeModerationStatus(raw: unknown): ModerationProfileStatus {
  const upper = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (upper === "VERIFIED") return "VERIFIED";
  if (upper === "IGNORED") return "IGNORED";
  return "UNVERIFIED";
}

export function normalizeProfileStatus(
  raw: unknown,
  opts?: { isPrivate?: boolean }
): CanonicalProfileStatus {
  if (opts?.isPrivate) return "PRIVATE";
  const upper = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (upper === "PRIVATE") return "PRIVATE";
  return normalizeModerationStatus(upper);
}

/**
 * Parses an incoming status filter or mutation value.
 * Accepts canonical `"UNVERIFIED" | "VERIFIED" | "IGNORED"`, and also maps legacy
 * `"PENDING"` / `"PENDING_REVIEW"` query values to `"UNVERIFIED"` for backward compatibility.
 */
export function parseModerationStatusParam(
  raw: unknown
): ModerationProfileStatus | null {
  const upper = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (upper === "VERIFIED") return "VERIFIED";
  if (upper === "IGNORED") return "IGNORED";
  if (upper === "UNVERIFIED" || upper === "PENDING" || upper === "PENDING_REVIEW") {
    return "UNVERIFIED";
  }
  return null;
}

export function formatProfileStatusLabel(status: CanonicalProfileStatus): string {
  if (status === "PRIVATE") return "Private";
  if (status === "VERIFIED") return "Verified";
  if (status === "IGNORED") return "Ignored";
  return "Unverified";
}
