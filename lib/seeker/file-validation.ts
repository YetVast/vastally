/**
 * Shared validation constants and helpers for Bride/Groom profile photo and bio-data uploads.
 * Enforces extension, MIME type, binary magic bytes, per-file size (15 MB), total size (50 MB),
 * maximum file count (7 per Seeker registration), duplicate detection, and collision-safe naming.
 */

export const MAX_SEEKER_UPLOAD_FILES = 7;
export const MAX_SEEKER_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_SEEKER_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MB

export const ALLOWED_UPLOAD_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".pdf",
] as const;

export const ALLOWED_UPLOAD_MIME_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export const UPLOAD_ACCEPT_ATTRIBUTE =
  ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf";

const ALLOWED_EXT_SET = new Set<string>(ALLOWED_UPLOAD_EXTENSIONS);
const ALLOWED_MIME_SET = new Set<string>(ALLOWED_UPLOAD_MIME_TYPES);

const EXT_TO_CANONICAL_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

const MIME_TO_ALLOWED_EXTS: Record<string, ReadonlySet<string>> = {
  "image/jpeg": new Set([".jpg", ".jpeg"]),
  "image/jpg": new Set([".jpg", ".jpeg"]),
  "image/png": new Set([".png"]),
  "image/webp": new Set([".webp"]),
  "application/pdf": new Set([".pdf"]),
};

export function extractFileExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() || "";
  const lastDot = base.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === base.length - 1) return "";
  return base.slice(lastDot).toLowerCase();
}

export function normalizeUploadMimeType(mimeType: string): string {
  const normalized = (mimeType || "").trim().toLowerCase().split(";")[0]?.trim() || "";
  if (normalized === "image/jpg") return "image/jpeg";
  return normalized;
}

/**
 * Strips path separators and unsafe characters from user-supplied original filenames
 * for safe metadata display and Content-Disposition headers.
 */
export function sanitizeOriginalFileName(rawName: string): string {
  const leaf = (rawName || "file").split(/[\\/]/).pop() || "file";
  const cleaned = leaf
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned === "." || cleaned === "..") return "file";
  if (cleaned.length <= 180) return cleaned;
  const ext = extractFileExtension(cleaned);
  const stemLen = Math.max(1, 180 - ext.length);
  return `${cleaned.slice(0, stemLen)}${ext}`;
}

/**
 * Produces a filesystem/GitHub-safe ASCII slug from the filename stem.
 */
export function slugifyFileStem(fileName: string): string {
  const safe = sanitizeOriginalFileName(fileName);
  const ext = extractFileExtension(safe);
  const stem = ext ? safe.slice(0, -ext.length) : safe;
  const slug = stem
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return slug || "file";
}

/**
 * Formats a stored GitHub filename matching:
 *   `<NN>_<YYYYmmmDDHHmmss>_<slug>.<ext>`
 * e.g. `01_2026Dec22153045_bride-photo.jpg`
 */
export function buildStoredSeekerFileName(params: {
  fileIndex: number;
  uploadTimestamp: string;
  originalFileName: string;
  mimeType: string;
}): string {
  const paddedIndex = String(params.fileIndex).padStart(2, "0");
  const slug = slugifyFileStem(params.originalFileName);
  const rawExt = extractFileExtension(params.originalFileName);
  const canonicalMime = normalizeUploadMimeType(params.mimeType);
  const fallbackExt =
    canonicalMime === "application/pdf"
      ? ".pdf"
      : canonicalMime === "image/png"
        ? ".png"
        : canonicalMime === "image/webp"
          ? ".webp"
          : ".jpg";
  const ext = ALLOWED_EXT_SET.has(rawExt) ? rawExt : fallbackExt;
  return `${paddedIndex}_${params.uploadTimestamp}_${slug}${ext}`;
}

/**
 * Formats a predictable profile photo filename matching:
 *   `<profileId>_photo<index>.<extension>`
 * e.g. `ANANYAK1997Mar140642A_photo1.jpg`
 */
export function buildProfilePhotoFileName(params: {
  profileId: string;
  photoIndex: number;
  originalFileName: string;
  mimeType: string;
}): string {
  const safeProfileId = params.profileId
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "");
  const safeIndex = Math.max(1, Math.floor(params.photoIndex));
  const rawExt = extractFileExtension(params.originalFileName);
  const canonicalMime = normalizeUploadMimeType(params.mimeType);
  const fallbackExt =
    canonicalMime === "image/png"
      ? ".png"
      : canonicalMime === "image/webp"
        ? ".webp"
        : ".jpg";
  const ext =
    ALLOWED_EXT_SET.has(rawExt) && rawExt !== ".pdf" ? rawExt : fallbackExt;
  return `${safeProfileId || "profile"}_photo${safeIndex}${ext}`;
}

/**
 * Inspects binary magic bytes to verify actual file signature matches the declared MIME type.
 */
export function hasValidSeekerUploadMagicBytes(
  bytes: Uint8Array,
  declaredMimeType: string
): boolean {
  const mime = normalizeUploadMimeType(declaredMimeType);
  if (mime === "application/pdf") {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x25 && // %
      bytes[1] === 0x50 && // P
      bytes[2] === 0x44 && // D
      bytes[3] === 0x46 // F
    );
  }
  if (mime === "image/jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }
  if (mime === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === "image/webp") {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50 // P
    );
  }
  return false;
}

export interface FileMetadataValidationResult {
  valid: boolean;
  error?: string;
  normalizedMimeType?: string;
  extension?: string;
  sanitizedFileName?: string;
}

/**
 * Validates file extension, MIME type, extension/MIME consistency, non-empty size,
 * and 15 MB per-file limit. Safe for both client and server use.
 */
export function validateSeekerUploadFileMetadata(file: {
  name: string;
  type: string;
  size: number;
}): FileMetadataValidationResult {
  const sanitizedFileName = sanitizeOriginalFileName(file.name);
  const ext = extractFileExtension(sanitizedFileName);
  const rawMime = (file.type || "").trim().toLowerCase().split(";")[0]?.trim() || "";

  if (!ext || !ALLOWED_EXT_SET.has(ext)) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" has an unsupported extension${ext ? ` (${ext})` : ""}. Allowed formats: JPG, JPEG, PNG, WEBP, and PDF.`,
    };
  }

  // Some browsers omit file.type for certain drag-drop sources; infer only from allowlisted ext if empty.
  const effectiveMime = rawMime || EXT_TO_CANONICAL_MIME[ext] || "";
  if (!ALLOWED_MIME_SET.has(effectiveMime)) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" has an unsupported MIME type (${effectiveMime || "unknown"}). Allowed formats: JPG, JPEG, PNG, WEBP, and PDF.`,
    };
  }

  const normalizedMime = normalizeUploadMimeType(effectiveMime);
  const allowedExtsForMime = MIME_TO_ALLOWED_EXTS[normalizedMime];
  if (!allowedExtsForMime || !allowedExtsForMime.has(ext)) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" extension (${ext}) does not match its MIME type (${normalizedMime}).`,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" is empty and cannot be uploaded.`,
    };
  }

  if (file.size > MAX_SEEKER_FILE_BYTES) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" (${formatUploadFileSize(file.size)}) exceeds the 15 MB per-file limit.`,
    };
  }

  return {
    valid: true,
    normalizedMimeType: normalizedMime,
    extension: ext,
    sanitizedFileName,
  };
}

export function formatUploadFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getUploadFileTypeLabel(mimeType: string, fileName?: string): string {
  const mime = normalizeUploadMimeType(mimeType);
  if (mime === "application/pdf") return "PDF Document";
  if (mime === "image/png") return "PNG Image";
  if (mime === "image/webp") return "WEBP Image";
  if (mime === "image/jpeg") {
    const ext = fileName ? extractFileExtension(fileName) : "";
    return ext === ".jpeg" ? "JPEG Image" : "JPG Image";
  }
  return "File";
}

export function isPdfUpload(mimeType: string): boolean {
  return normalizeUploadMimeType(mimeType) === "application/pdf";
}

export function isImageUpload(mimeType: string): boolean {
  const mime = normalizeUploadMimeType(mimeType);
  return mime === "image/jpeg" || mime === "image/png" || mime === "image/webp";
}
