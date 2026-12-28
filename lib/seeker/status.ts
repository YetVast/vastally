import { HttpError } from "@/lib/errors";

/**
 * Single source of truth for canonical VMV profile statuses.
 *
 * Permitted canonical values:
 * - VERIFIED: Approved profile
 * - NOT_VERIFIED: Awaiting verification or not yet verified (replaces legacy PENDING / PENDING_REVIEW / UNVERIFIED)
 * - IGNORED: Excluded by UnitAdmin
 * - PRIVATE: Private profile created by a user (never carries a moderation status)
 * - DRAFT: Newly imported profile persisted prior to user review and save in editBioData
 */

export type ModerationProfileStatus = "VERIFIED" | "NOT_VERIFIED" | "IGNORED";
export type CanonicalProfileStatus = ModerationProfileStatus | "PRIVATE" | "DRAFT";

export function isNotVerifiedLikeStatus(raw: unknown): boolean {
  const upper = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return (
    upper === "NOT_VERIFIED" ||
    upper === "PENDING" ||
    upper === "PENDING_REVIEW" ||
    upper === "UNVERIFIED"
  );
}

export function normalizeModerationStatus(raw: unknown): ModerationProfileStatus {
  const upper = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (upper === "VERIFIED") return "VERIFIED";
  if (upper === "IGNORED") return "IGNORED";
  return "NOT_VERIFIED";
}

export function normalizeProfileStatus(
  raw: unknown,
  opts?: { isPrivate?: boolean }
): CanonicalProfileStatus {
  if (opts?.isPrivate) return "PRIVATE";
  const upper = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (upper === "PRIVATE") return "PRIVATE";
  if (upper === "DRAFT") return "DRAFT";
  return normalizeModerationStatus(upper);
}

/**
 * Parses an incoming status filter or mutation value.
 * Accepts canonical `"NOT_VERIFIED" | "VERIFIED" | "IGNORED"`, and maps legacy
 * `"PENDING"` / `"PENDING_REVIEW"` / `"UNVERIFIED"` values to `"NOT_VERIFIED"`
 * so existing records and requests remain readable during rollout.
 */
export function parseModerationStatusParam(
  raw: unknown
): ModerationProfileStatus | null {
  const upper = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (upper === "VERIFIED") return "VERIFIED";
  if (upper === "IGNORED") return "IGNORED";
  if (isNotVerifiedLikeStatus(upper)) {
    return "NOT_VERIFIED";
  }
  return null;
}

/** For a status sent by a client that must be one of the three. */
export function requireModerationStatus(raw: unknown): ModerationProfileStatus {
  const status = parseModerationStatusParam(raw);
  if (!status) {
    throw new HttpError(400, 'Status must be "NOT_VERIFIED", "VERIFIED", or "IGNORED".');
  }
  return status;
}

export function formatProfileStatusLabel(status: CanonicalProfileStatus | string): string {
  const upper = typeof status === "string" ? status.trim().toUpperCase() : "";
  if (upper === "PRIVATE") return "Private";
  if (upper === "VERIFIED") return "Verified";
  if (upper === "IGNORED") return "Ignored";
  if (upper === "APPROVED") return "Approved";
  if (upper === "REJECTED") return "Rejected";
  if (upper === "DRAFT") return "Draft";
  return "Not Verified";
}
