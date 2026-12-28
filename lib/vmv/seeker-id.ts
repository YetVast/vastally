import crypto from "crypto";
import { HttpError } from "@/lib/errors";
import { formatUnitIdTimestampUtc, normalizeUnitNameForId } from "./unit-id";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function isValidSeekerEmail(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length <= 254 && EMAIL_PATTERN.test(trimmed);
}

function buildSeekerId(who: string, unitId: string, timestamp: Date): string {
  const unit = unitId.trim();
  if (!unit || unit.length > 160 || /[/\\#\s]/.test(unit)) {
    throw new HttpError(400, "Invalid unitId for Seeker document ID generation.");
  }
  return `${who}_${unit}_${formatUnitIdTimestampUtc(timestamp)}`;
}

/** Id of a member's registration in one unit: `<account>_<unit id>_<time>`. */
export function generateCanonicalSeekerId(
  yvUserId: string,
  unitId: string,
  timestamp: Date = new Date()
): string {
  const account = normalizeUnitNameForId(yvUserId);
  if (!account || account === "pending") {
    throw new HttpError(400, "A valid Yet Vast user ID is required for Seeker ID generation.");
  }
  return buildSeekerId(account, unitId, timestamp);
}

/** Id of an invitation that nobody has accepted yet. It holds a hash, never the email itself. */
export function generatePendingSeekerId(
  email: string,
  unitId: string,
  timestamp: Date = new Date()
): string {
  const normalized = email.trim().toLowerCase();
  if (!isValidSeekerEmail(normalized)) {
    throw new HttpError(400, "A valid email address is required for pending Seeker ID generation.");
  }
  const hash = crypto.createHash("sha256").update(normalized).digest("hex").slice(0, 12);
  return buildSeekerId(`pending_${hash}`, unitId, timestamp);
}
