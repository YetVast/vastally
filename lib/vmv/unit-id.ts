import { normalizeUnitSlug } from "@/lib/vmv/slug";

const UTC_MONTH_ABBREVIATIONS = [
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

/**
 * Normalizes a unit's display name for use as the prefix of a deterministic unit ID.
 * Reuses `normalizeUnitSlug` so leading/trailing whitespace is trimmed, characters are
 * lowercased, whitespace and unsupported characters become hyphens, consecutive hyphens
 * collapse, and leading/trailing hyphens are stripped.
 */
export function normalizeUnitNameForId(unitName: string): string {
  if (typeof unitName !== "string") {
    return "";
  }
  return normalizeUnitSlug(unitName);
}

/**
 * Formats a `Date` in UTC as `YYYYmmmDDHHMMSS` using a title-case three-letter
 * English month abbreviation and 24-hour clock (e.g. `2026Dec22143508`).
 */
export function formatUtcUnitTimestamp(timestamp: Date): string {
  if (!(timestamp instanceof Date) || Number.isNaN(timestamp.getTime())) {
    throw new Error("A valid Date timestamp is required to format a unit ID.");
  }

  const year = String(timestamp.getUTCFullYear()).padStart(4, "0");
  const month = UTC_MONTH_ABBREVIATIONS[timestamp.getUTCMonth()]!;
  const day = String(timestamp.getUTCDate()).padStart(2, "0");
  const hour = String(timestamp.getUTCHours()).padStart(2, "0");
  const minute = String(timestamp.getUTCMinutes()).padStart(2, "0");
  const second = String(timestamp.getUTCSeconds()).padStart(2, "0");

  return `${year}${month}${day}${hour}${minute}${second}`;
}

/**
 * Generates a deterministic server-side VMV unit document ID in the exact format:
 * `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`
 *
 * Uses UTC strictly and appends no random characters, UUIDs, or arbitrary suffixes.
 */
export function generateUnitId(unitName: string, timestamp: Date): string {
  const normalizedName = normalizeUnitNameForId(unitName);
  if (!normalizedName) {
    throw new Error("Unit Name must contain at least one letter or number.");
  }
  return `${normalizedName}_unit${formatUtcUnitTimestamp(timestamp)}`;
}

/**
 * Returns the milliseconds remaining until the next UTC second boundary (+5ms buffer)
 * so a same-name, same-second collision retry uses a strictly newer real timestamp.
 */
export function msUntilNextUtcSecond(timestamp: Date): number {
  const ms = timestamp.getUTCMilliseconds();
  return Math.max(1, 1000 - ms + 5);
}
