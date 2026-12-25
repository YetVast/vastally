import {
  extractFileExtension,
  formatUploadFileSize,
  MAX_SEEKER_FILE_BYTES,
  MAX_SEEKER_TOTAL_BYTES,
  normalizeUploadMimeType,
  sanitizeOriginalFileName,
} from "@/lib/seeker/file-validation";

export const MAX_BULK_IMPORT_FILES = 25;
export const MAX_INGESTION_FILE_BYTES = MAX_SEEKER_FILE_BYTES; // 15 MB
export const MAX_BULK_TOTAL_BYTES = MAX_SEEKER_TOTAL_BYTES; // 50 MB

export const SINGLE_FILE_ALLOWED_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".pdf",
  ".docx",
  ".doc",
] as const;

export const BULK_ALLOWED_EXTENSIONS = [
  ".xlsx",
  ".xls",
  ".pdf",
  ".docx",
  ".doc",
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
] as const;

export const SINGLE_FILE_ACCEPT_ATTRIBUTE =
  ".jpg,.jpeg,.png,.webp,.pdf,.docx,.doc,image/jpeg,image/png,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword";

export const BULK_ACCEPT_ATTRIBUTE =
  ".xlsx,.xls,.pdf,.docx,.doc,.jpg,.jpeg,.png,.webp,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,image/jpeg,image/png,image/webp";

const EXT_TO_CANONICAL_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".xlsx":
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
};

const MIME_TO_ALLOWED_EXTS: Record<string, ReadonlySet<string>> = {
  "image/jpeg": new Set([".jpg", ".jpeg"]),
  "image/png": new Set([".png"]),
  "image/webp": new Set([".webp"]),
  "application/pdf": new Set([".pdf"]),
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    new Set([".docx"]),
  "application/msword": new Set([".doc"]),
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    new Set([".xlsx"]),
  "application/vnd.ms-excel": new Set([".xls"]),
  // Some OS/browser upload dialogs send generic binary MIME types for Office files
  "application/octet-stream": new Set([".docx", ".doc", ".xlsx", ".xls"]),
  "application/zip": new Set([".docx", ".xlsx"]),
};

export type IngestionFileKind =
  | "image"
  | "pdf"
  | "docx"
  | "doc"
  | "xlsx"
  | "xls"
  | "unknown";

export function isZipMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

export function isOle2MagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  );
}

export function isPdfMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

export function isImageMagicBytes(
  bytes: Uint8Array
): "image/jpeg" | "image/png" | "image/webp" | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function detectIngestionFileKind(
  bytes: Uint8Array,
  extension: string
): IngestionFileKind {
  const ext = extension.toLowerCase();
  if (isPdfMagicBytes(bytes)) return "pdf";
  const imgMime = isImageMagicBytes(bytes);
  if (imgMime) return "image";
  if (isZipMagicBytes(bytes)) {
    if (ext === ".xlsx") return "xlsx";
    if (ext === ".docx") return "docx";
    return "unknown";
  }
  if (isOle2MagicBytes(bytes)) {
    if (ext === ".xls") return "xls";
    if (ext === ".doc") return "doc";
    return "unknown";
  }
  return "unknown";
}

export interface IngestionFileValidationResult {
  valid: boolean;
  error?: string;
  extension?: string;
  normalizedMimeType?: string;
  sanitizedFileName?: string;
  fileKind?: IngestionFileKind;
}

export function validateIngestionFileMetadata(
  file: { name: string; type: string; size: number },
  mode: "single" | "bulk"
): IngestionFileValidationResult {
  const sanitizedFileName = sanitizeOriginalFileName(file.name);
  const ext = extractFileExtension(sanitizedFileName);
  const allowedExts: ReadonlySet<string> = new Set(
    mode === "single" ? SINGLE_FILE_ALLOWED_EXTENSIONS : BULK_ALLOWED_EXTENSIONS
  );
  const allowedDesc =
    mode === "single"
      ? "JPG, JPEG, PNG, WEBP, PDF, DOCX, and DOC"
      : "XLSX, XLS, PDF, DOCX, DOC, JPG, JPEG, PNG, and WEBP";

  if (!ext || !allowedExts.has(ext)) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" has an unsupported format${ext ? ` (${ext})` : ""}. Supported formats: ${allowedDesc}.`,
    };
  }

  const rawMime = normalizeUploadMimeType(file.type || "");
  const effectiveMime = rawMime || EXT_TO_CANONICAL_MIME[ext] || "";
  const allowedForMime = MIME_TO_ALLOWED_EXTS[effectiveMime];

  if (!allowedForMime || !allowedForMime.has(ext)) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" extension (${ext}) does not match its MIME type (${effectiveMime || "unknown"}).`,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" is empty (0 bytes).`,
    };
  }

  if (file.size > MAX_INGESTION_FILE_BYTES) {
    return {
      valid: false,
      error: `File "${sanitizedFileName}" (${formatUploadFileSize(file.size)}) exceeds the 15 MB per-file limit.`,
    };
  }

  return {
    valid: true,
    extension: ext,
    normalizedMimeType: EXT_TO_CANONICAL_MIME[ext] || effectiveMime,
    sanitizedFileName,
  };
}

/**
 * Validates actual file magic bytes against extension on the server.
 */
export function validateIngestionFileSignature(
  bytes: Uint8Array,
  extension: string,
  sanitizedFileName: string
): { valid: boolean; fileKind: IngestionFileKind; error?: string } {
  const kind = detectIngestionFileKind(bytes, extension);
  const ext = extension.toLowerCase();

  if (ext === ".pdf" && kind !== "pdf") {
    return {
      valid: false,
      fileKind: "unknown",
      error: `File "${sanitizedFileName}" does not have a valid PDF signature (%PDF-).`,
    };
  }
  if ((ext === ".jpg" || ext === ".jpeg" || ext === ".png" || ext === ".webp") && kind !== "image") {
    return {
      valid: false,
      fileKind: "unknown",
      error: `File "${sanitizedFileName}" does not match a valid image signature.`,
    };
  }
  if (ext === ".jpg" || ext === ".jpeg") {
    if (isImageMagicBytes(bytes) !== "image/jpeg") {
      return {
        valid: false,
        fileKind: "unknown",
        error: `File "${sanitizedFileName}" does not have a valid JPEG signature.`,
      };
    }
  }
  if (ext === ".png" && isImageMagicBytes(bytes) !== "image/png") {
    return {
      valid: false,
      fileKind: "unknown",
      error: `File "${sanitizedFileName}" does not have a valid PNG signature.`,
    };
  }
  if (ext === ".webp" && isImageMagicBytes(bytes) !== "image/webp") {
    return {
      valid: false,
      fileKind: "unknown",
      error: `File "${sanitizedFileName}" does not have a valid WEBP signature.`,
    };
  }
  if (ext === ".docx" && kind !== "docx") {
    return {
      valid: false,
      fileKind: "unknown",
      error: `File "${sanitizedFileName}" is not a valid .docx archive.`,
    };
  }
  if (ext === ".xlsx" && kind !== "xlsx") {
    return {
      valid: false,
      fileKind: "unknown",
      error: `File "${sanitizedFileName}" is not a valid .xlsx workbook archive.`,
    };
  }
  if (ext === ".doc" && kind !== "doc") {
    // Some users rename .docx to .doc — detect cleanly
    if (isZipMagicBytes(bytes)) {
      return { valid: true, fileKind: "docx" };
    }
    return {
      valid: false,
      fileKind: "unknown",
      error: `File "${sanitizedFileName}" is not a valid Word document.`,
    };
  }
  if (ext === ".xls" && kind !== "xls") {
    if (isZipMagicBytes(bytes)) {
      return { valid: true, fileKind: "xlsx" };
    }
    return {
      valid: false,
      fileKind: "unknown",
      error: `File "${sanitizedFileName}" is not a valid Excel workbook.`,
    };
  }

  return { valid: true, fileKind: kind };
}
