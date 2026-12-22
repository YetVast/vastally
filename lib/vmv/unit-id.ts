/**
 * Server-side Unit ID generator enforcing the canonical VMV format:
 *   `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`
 *
 * Example:
 *   `Hyderabad` at 2026-12-22T14:35:08.000Z -> `hyderabad_unit2026Dec22143508`
 *
 * Invariants:
 * - Always uses UTC and 24-hour time formatting (00-23).
 * - Never appends random suffixes, UUIDs, or unrelated identifiers.
 * - Callers must pass a single Date instance to reuse the exact same timestamp for `createdAt`.
 */

export const UNIT_ID_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const UNIT_ID_REGEX =
  /^[a-z0-9]+(?:_[a-z0-9]+)*_unit\d{4}(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:0[1-9]|[12]\d|3[01])(?:[01]\d|2[0-3])[0-5]\d[0-5]\d$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Normalizes a human-readable unit name for the `<normalized_unit_name>` prefix:
 * - Trims leading and trailing whitespace.
 * - Converts to lowercase.
 * - Replaces whitespace and separator characters with a single underscore.
 * - Removes remaining unsupported characters (anything outside `a-z`, `0-9`, `_`).
 * - Collapses repeated underscores and strips leading/trailing underscores.
 */
export function normalizeUnitNameForId(rawName: string): string {
  if (typeof rawName !== "string") return "";
  return rawName
    .trim()
    .toLowerCase()
    .replace(/[\s\-_./\\,;:]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Formats a Date into `YYYYmmmDDHHMMSS` using UTC and 24-hour clock.
 */
export function formatUnitIdTimestampUtc(timestamp: Date): string {
  if (!(timestamp instanceof Date) || Number.isNaN(timestamp.getTime())) {
    throw new Error("A valid Date instance is required to generate a unit ID timestamp.");
  }
  const year = String(timestamp.getUTCFullYear()).padStart(4, "0");
  const month = UNIT_ID_MONTHS[timestamp.getUTCMonth()];
  const day = pad2(timestamp.getUTCDate());
  const hour = pad2(timestamp.getUTCHours());
  const minute = pad2(timestamp.getUTCMinutes());
  const second = pad2(timestamp.getUTCSeconds());
  return `${year}${month}${day}${hour}${minute}${second}`;
}

/**
 * Generates the canonical deterministic-format unit ID using one UTC timestamp.
 */
export function generateUnitId(unitName: string, timestamp: Date = new Date()): string {
  const normalizedName = normalizeUnitNameForId(unitName);
  if (!normalizedName) {
    const err = new Error(
      "Unit Name must contain at least one letter or number to generate a valid Unit ID."
    ) as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  const ts = formatUnitIdTimestampUtc(timestamp);
  return `${normalizedName}_unit${ts}`;
}

/**
 * Validates whether a string matches the exact generated VMV unit ID format.
 */
export function isValidGeneratedUnitId(unitId: string): boolean {
  if (typeof unitId !== "string") return false;
  return UNIT_ID_REGEX.test(unitId);
}
