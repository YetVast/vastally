import { buildPhoneActionLinks } from "@/lib/document-processing/normalization/phoneNormalizer";
import { HttpError } from "@/lib/errors";
import type { SelectionImageUpload } from "@/lib/github/github-storage";
import { hasValidSeekerUploadMagicBytes, normalizeUploadMimeType } from "@/lib/seeker/file-validation";
import type { SaveUnitInput } from "@/types/vmv";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DESCRIPTION_LENGTH = 500;

const invalid = (message: string) => new HttpError(400, message);
const isMissing = (value: unknown) => value === undefined || value === null;

/** Returns the address in lower case, or `null` when it is not an email address. */
export function parseEmail(raw: unknown): string | null {
  const email = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return EMAIL_PATTERN.test(email) ? email : null;
}

export function parseUnitName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (name.length < 2 || name.length > 80) {
    throw invalid("Unit Name must be between 2 and 80 characters.");
  }
  return name;
}

export function parseUnitAdminEmails(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw invalid("At least one valid UnitAdmin email address is required.");
  }
  const emails = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") throw invalid("Each UnitAdmin email must be a text email address.");
    if (!item.trim()) {
      throw invalid(
        "UnitAdmin email addresses cannot be blank. At least one valid UnitAdmin email must remain."
      );
    }
    const email = parseEmail(item);
    if (!email) throw invalid(`Invalid UnitAdmin email address: "${item.trim()}".`);
    if (emails.has(email)) {
      throw invalid(`Duplicate UnitAdmin email addresses are not allowed: ${email}.`);
    }
    emails.add(email);
  }
  return [...emails];
}

export function parseUnitDescription(raw: unknown): string | undefined {
  if (isMissing(raw)) return undefined;
  if (typeof raw !== "string") throw invalid("Unit description must be text.");
  const description = raw.trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw invalid(`Unit description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer.`);
  }
  return description || undefined;
}

export function parseUnitPhone(raw: unknown): string | undefined {
  if (isMissing(raw)) return undefined;
  if (typeof raw !== "string") throw invalid("UnitAdmin phone number must be a string.");
  const phone = raw.trim();
  if (phone && !buildPhoneActionLinks(phone)) {
    throw invalid("Please enter a valid UnitAdmin contact phone number (7–15 digits).");
  }
  return phone || undefined;
}

export function parseYvUserId(raw: unknown): string | null {
  if (isMissing(raw)) return null;
  if (typeof raw !== "string") throw invalid("Yet Vast User ID must be text.");
  const userId = raw.trim();
  if (/[\s,/\\[\]]/.test(userId) || userId.length > 128) {
    throw invalid("Invalid Yet Vast User ID format.");
  }
  return userId || null;
}

export type UnitImageSlot = "bride" | "groom";

export type UnitImageChange =
  | { action: "KEEP" }
  | { action: "REMOVE" }
  | { action: "UPLOAD"; image: SelectionImageUpload };

/** What to do with one of the two selection pictures. Checks that an upload really is a picture. */
export function parseUnitImageChange(input: SaveUnitInput, slot: UnitImageSlot): UnitImageChange {
  const base64Content = input[`${slot}SelectionImageBase64`];
  const mimeType = input[`${slot}SelectionImageMimeType`];
  const action = input[`${slot}ImageAction`] ?? (base64Content ? "UPLOAD" : "KEEP");
  if (action !== "UPLOAD") return { action: action === "REMOVE" ? "REMOVE" : "KEEP" };

  const label = slot === "bride" ? "Bride Selection Image" : "Groom Selection Image";
  if (typeof base64Content !== "string" || !base64Content.trim()) {
    throw invalid(`${label} file data is missing.`);
  }
  const type = typeof mimeType === "string" ? normalizeUploadMimeType(mimeType) : "";
  if (!IMAGE_TYPES.has(type)) throw invalid(`${label} must be a JPG, PNG, or WebP image.`);
  const bytes = Buffer.from(base64Content, "base64");
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
    throw invalid(`${label} must be between 1 byte and 5MB.`);
  }
  if (!hasValidSeekerUploadMagicBytes(bytes, type)) {
    throw invalid(`${label} is not a valid picture file.`);
  }
  return { action: "UPLOAD", image: { base64Content, mimeType: type } };
}
