import { HttpError } from "@/lib/errors";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Lower-case letters and digits, with one underscore between words. */
export function normalizeUnitNameForId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s\-_./\\,;:]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

/** `YYYYMmmDDHHMMSS` in UTC, for example `2026Dec22143508`. */
export function formatUnitIdTimestampUtc(timestamp: Date): string {
  const [year, month, day, hour, minute, second] = timestamp.toISOString().split(/[-T:.]/);
  return `${year}${MONTHS[Number(month) - 1]}${day}${hour}${minute}${second}`;
}

/** `<name>_unit<time of creation>`, for example `hyderabad_unit2026Dec22143508`. */
export function generateUnitId(unitName: string, timestamp: Date = new Date()): string {
  const name = normalizeUnitNameForId(unitName);
  if (!name) {
    throw new HttpError(
      400,
      "Unit Name must contain at least one letter or number to generate a valid Unit ID."
    );
  }
  return `${name}_unit${formatUnitIdTimestampUtc(timestamp)}`;
}
