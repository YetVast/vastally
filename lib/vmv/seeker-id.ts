import crypto from "crypto";
import { UNIT_ID_MONTHS, formatUnitIdTimestampUtc } from "./unit-id";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const MONTH_PATTERN = UNIT_ID_MONTHS.join("|");
const TS_PATTERN = `\\d{4}(?:${MONTH_PATTERN})(?:0[1-9]|[12]\\d|3[01])(?:[01]\\d|2[0-3])[0-5]\\d[0-5]\\d`;

export const PENDING_SEEKER_ID_REGEX = new RegExp(
  `^pending_[a-f0-9]{12}_[a-zA-Z0-9_-]+_${TS_PATTERN}$`
);

export const CANONICAL_SEEKER_ID_REGEX = new RegExp(
  `^[a-z0-9]+(?:_[a-z0-9]+)*_[a-zA-Z0-9_-]+_${TS_PATTERN}$`
);

/**
 * Formats a Date into UTC 24-hour `YYYYmmmDDHHmmss` (e.g. `2026Dec22153045`).
 * Reuses the canonical VMV UTC timestamp formatter from `lib/vmv/unit-id.ts`.
 */
export function formatSeekerIdTimestampUtc(timestamp: Date = new Date()): string {
  return formatUnitIdTimestampUtc(timestamp);
}

/**
 * Normalizes a verified Yet Vast user ID strictly for use as the `<useryetvastid>`
 * document ID prefix. Never alters the stored canonical `yvUserId` field value.
 */
export function normalizeYvUserIdForDocId(yvUserId: string): string {
  if (typeof yvUserId !== "string") return "";
  return yvUserId
    .trim()
    .toLowerCase()
    .replace(/[\s\-./\\,:;]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Validates and sanitizes a unitId segment for document ID generation.
 */
function assertSafeUnitIdSegment(unitId: string): string {
  const trimmed = (unitId || "").trim();
  if (!trimmed || /[/\\#\s]/.test(trimmed) || trimmed.length > 160) {
    const err = new Error("Invalid unitId for Seeker document ID generation.") as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }
  return trimmed;
}

/**
 * Computes a short non-PII SHA-256 hash prefix for pending registration IDs so raw
 * email addresses are never exposed inside Firestore document IDs or API paths.
 */
export function hashNormalizedEmailForPendingId(emailNormalized: string): string {
  return crypto.createHash("sha256").update(emailNormalized, "utf8").digest("hex").slice(0, 12);
}

/**
 * Generates the canonical `vmv_seekers` document ID:
 *   `<useryetvastid>_<unitid>_<YYYYmmmDDHHmmss>`
 *
 * Example:
 *   `yvuser123_hyderabad_unit2026Dec22143000_2026Dec22153045`
 */
export function generateCanonicalSeekerId(
  yvUserId: string,
  unitId: string,
  timestamp: Date = new Date()
): string {
  const userSegment = normalizeYvUserIdForDocId(yvUserId);
  if (!userSegment || userSegment === "pending") {
    const err = new Error("A valid Yet Vast user ID is required for Seeker ID generation.") as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }
  const safeUnitId = assertSafeUnitIdSegment(unitId);
  const ts = formatSeekerIdTimestampUtc(timestamp);
  return `${userSegment}_${safeUnitId}_${ts}`;
}

/**
 * Generates the pending `vmv_seekers` document ID for a UnitAdmin-created Seeker
 * whose Yet Vast identity has not yet been linked:
 *   `pending_<emailHash12>_<unitid>_<YYYYmmmDDHHmmss>`
 *
 * When the intended person subsequently authenticates with a verified matching email,
 * the document is atomically promoted to `generateCanonicalSeekerId(yvUserId, unitId, createdAt)`.
 */
export function generatePendingSeekerId(
  emailNormalized: string,
  unitId: string,
  timestamp: Date = new Date()
): string {
  const safeEmail = normalizeSeekerEmail(emailNormalized);
  if (!isValidSeekerEmail(safeEmail)) {
    const err = new Error("A valid email address is required for pending Seeker ID generation.") as Error & {
      status?: number;
    };
    err.status = 400;
    throw err;
  }
  const emailHash = hashNormalizedEmailForPendingId(safeEmail);
  const safeUnitId = assertSafeUnitIdSegment(unitId);
  const ts = formatSeekerIdTimestampUtc(timestamp);
  return `pending_${emailHash}_${safeUnitId}_${ts}`;
}

export function isPendingVmvSeekerId(seekerId: string): boolean {
  return typeof seekerId === "string" && PENDING_SEEKER_ID_REGEX.test(seekerId);
}

export function isCanonicalVmvSeekerId(seekerId: string): boolean {
  if (typeof seekerId !== "string") return false;
  if (seekerId.startsWith("pending_")) return false;
  return CANONICAL_SEEKER_ID_REGEX.test(seekerId);
}

export function normalizeSeekerEmail(raw: string): string {
  if (typeof raw !== "string") return "";
  return raw.trim().toLowerCase();
}

export function isValidSeekerEmail(email: string): boolean {
  if (typeof email !== "string") return false;
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return EMAIL_REGEX.test(trimmed);
}
