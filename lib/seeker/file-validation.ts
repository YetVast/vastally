/**
 * What may be uploaded. The browser uses these checks to answer straight away, and the server
 * uses the same ones to decide.
 */
const MB = 1024 * 1024;

export const MAX_SEEKER_UPLOAD_FILES = 7;
export const MAX_SEEKER_FILE_BYTES = 15 * MB;
export const MAX_SEEKER_TOTAL_BYTES = 50 * MB;
export const MAX_BULK_IMPORT_FILES = 25;
export const MAX_BULK_TOTAL_BYTES = 50 * MB;

export type UploadKind = "image" | "pdf" | "word" | "excel";

/** Extension, the MIME type that belongs to it, and what a file of that type starts with. */
const FILE_TYPES: Record<string, { kind: UploadKind; mimeType: string; content: FileContent }> = {
  ".jpg": { kind: "image", mimeType: "image/jpeg", content: "image/jpeg" },
  ".jpeg": { kind: "image", mimeType: "image/jpeg", content: "image/jpeg" },
  ".png": { kind: "image", mimeType: "image/png", content: "image/png" },
  ".webp": { kind: "image", mimeType: "image/webp", content: "image/webp" },
  ".pdf": { kind: "pdf", mimeType: "application/pdf", content: "application/pdf" },
  ".docx": {
    kind: "word",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    content: "zip",
  },
  ".doc": { kind: "word", mimeType: "application/msword", content: "zip" },
  ".xlsx": {
    kind: "excel",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    content: "zip",
  },
  ".xls": { kind: "excel", mimeType: "application/vnd.ms-excel", content: "zip" },
};

/** Which kinds each upload takes: files kept with a profile, one biodata, or many of them. */
const ACCEPTED_KINDS = {
  attachment: ["image", "pdf"],
  single: ["image", "pdf", "word"],
  bulk: ["image", "pdf", "word", "excel"],
} satisfies Record<string, UploadKind[]>;

export type UploadPurpose = keyof typeof ACCEPTED_KINDS;

const acceptedExtensions = (purpose: UploadPurpose) => {
  const kinds: UploadKind[] = ACCEPTED_KINDS[purpose];
  return Object.keys(FILE_TYPES).filter((extension) => kinds.includes(FILE_TYPES[extension].kind));
};

/** Value for the `accept` attribute of a file input. */
export function acceptAttribute(purpose: UploadPurpose): string {
  const extensions = acceptedExtensions(purpose);
  return [
    ...new Set([...extensions, ...extensions.map((extension) => FILE_TYPES[extension].mimeType)]),
  ].join(",");
}

/** What a file really is, whatever its name says. Word and Excel files are zip archives. */
type FileContent =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "application/pdf"
  | "zip"
  | "old-office";

const SIGNATURES: Array<{ content: FileContent; bytes: Array<number | null> }> = [
  { content: "application/pdf", bytes: [0x25, 0x50, 0x44, 0x46] },
  { content: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
  { content: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  {
    // "RIFF", four bytes with the size, "WEBP".
    content: "image/webp",
    bytes: [0x52, 0x49, 0x46, 0x46, null, null, null, null, 0x57, 0x45, 0x42, 0x50],
  },
  { content: "zip", bytes: [0x50, 0x4b, 0x03, 0x04] },
  { content: "old-office", bytes: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] },
];

/** How much of the start of a file {@link detectFileContent} needs. */
export const SIGNATURE_BYTES = 12;

export function detectFileContent(bytes: Uint8Array): FileContent | null {
  const match = SIGNATURES.find(({ bytes: signature }) =>
    signature.every((expected, index) => expected === null || bytes[index] === expected)
  );
  return match?.content ?? null;
}

export function extractFileExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() || "";
  const lastDot = base.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === base.length - 1) return "";
  return base.slice(lastDot).toLowerCase();
}

export function normalizeUploadMimeType(mimeType: string): string {
  const normalized = (mimeType || "").split(";")[0].trim().toLowerCase();
  return normalized === "image/jpg" ? "image/jpeg" : normalized;
}

/** Removes folders and unsafe characters from the name a file had on somebody's device. */
export function sanitizeOriginalFileName(rawName: string): string {
  const leaf = (rawName || "file").split(/[\\/]/).pop() || "file";
  const cleaned = leaf
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned === "." || cleaned === "..") return "file";
  if (cleaned.length <= 180) return cleaned;
  const extension = extractFileExtension(cleaned);
  return `${cleaned.slice(0, Math.max(1, 180 - extension.length))}${extension}`;
}

export type UploadCheck =
  | { valid: true; fileName: string; mimeType: string; kind: UploadKind }
  | { valid: false; error: string };

/** Types that browsers and phones send when they do not know a file. Its content decides then. */
const UNKNOWN_MIME_TYPES = new Set(["", "application/octet-stream", "application/zip"]);

/** Checks a file's name, type and size, without opening it. */
export function checkUpload(
  file: { name: string; type: string; size: number },
  purpose: UploadPurpose
): UploadCheck {
  const fileName = sanitizeOriginalFileName(file.name);
  const refuse = (reason: string): UploadCheck => ({
    valid: false,
    error: `File "${fileName}" ${reason}`,
  });

  const extension = extractFileExtension(fileName);
  const accepted = acceptedExtensions(purpose);
  if (!accepted.includes(extension)) {
    const names = accepted.map((item) => item.slice(1).toUpperCase()).join(", ");
    return refuse(
      `has an unsupported format${extension ? ` (${extension})` : ""}. Supported formats: ${names}.`
    );
  }
  const { kind, mimeType } = FILE_TYPES[extension];
  const declared = normalizeUploadMimeType(file.type);
  if (!UNKNOWN_MIME_TYPES.has(declared) && declared !== mimeType) {
    return refuse(`has the extension ${extension}, which does not match its type (${declared}).`);
  }
  if (!Number.isFinite(file.size) || file.size <= 0) return refuse("is empty.");
  if (file.size > MAX_SEEKER_FILE_BYTES) {
    return refuse(`(${formatUploadFileSize(file.size)}) exceeds the 15 MB per-file limit.`);
  }
  return { valid: true, fileName, mimeType, kind };
}

/** Why a file's content cannot be what its name says, or `null` when it can. */
export function checkUploadContent(bytes: Uint8Array, fileName: string): string | null {
  const extension = extractFileExtension(fileName);
  const type = FILE_TYPES[extension];
  const content = detectFileContent(bytes);
  if (content === "old-office" && (type?.kind === "word" || type?.kind === "excel")) {
    const [program, better] = type.kind === "word" ? ["Word", ".docx or PDF"] : ["Excel", ".xlsx"];
    return `File "${fileName}" is protected with a password or in the ${program} format from before 2007, which cannot be read. Please open it in ${program}, save it as ${better} without a password, and add that file instead.`;
  }
  if (!type || content !== type.content) {
    return `File "${fileName}" is damaged, or is not really a ${extension || "supported"} file.`;
  }
  return null;
}

/**
 * The name a file gets in storage: `<profileId>_photo<number>.jpg` for photos and
 * `<profileId>_file<number>.pdf` for documents. The name it had on somebody's phone or computer
 * often contains a person's name, so it is only kept in the database.
 */
export function buildStoredFileName(params: {
  profileId: string;
  fileIndex: number;
  mimeType: string;
}): string {
  const profileId = params.profileId.replace(/[^a-zA-Z0-9_-]/g, "") || "profile";
  const mimeType = normalizeUploadMimeType(params.mimeType);
  const extension =
    acceptedExtensions("attachment").find((item) => FILE_TYPES[item].mimeType === mimeType) ?? "";
  const kind = isImageUpload(mimeType) ? "photo" : "file";
  return `${profileId}_${kind}${params.fileIndex}${extension}`;
}

export function formatUploadFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / MB).toFixed(2)} MB`;
}

export function getUploadFileTypeLabel(mimeType: string): string {
  const mime = normalizeUploadMimeType(mimeType);
  if (mime === "application/pdf") return "PDF Document";
  return isImageUpload(mime) ? `${mime.slice("image/".length).toUpperCase()} Image` : "File";
}

export function isPdfUpload(mimeType: string): boolean {
  return normalizeUploadMimeType(mimeType) === "application/pdf";
}

export function isImageUpload(mimeType: string): boolean {
  return ["image/jpeg", "image/png", "image/webp"].includes(normalizeUploadMimeType(mimeType));
}
