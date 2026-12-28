import { ApiError, apiJson } from "@/lib/client/api";
import {
  checkUpload,
  checkUploadContent,
  formatUploadFileSize,
  isImageUpload,
  normalizeUploadMimeType,
  SIGNATURE_BYTES,
  type UploadPurpose,
} from "@/lib/seeker/file-validation";

/** The hosting refuses larger requests before they reach the app. */
const MAX_SENT_BYTES = 4 * 1024 * 1024;
/** Photos above this size are made smaller first. */
const LARGE_PHOTO_BYTES = 3 * 1024 * 1024;
const LARGE_PHOTO_SIDE = 2560;
/** Both pictures of a unit travel in one request, as text that is a third longer. */
const MAX_UNIT_PICTURE_BYTES = 1.5 * 1024 * 1024;
const UNIT_PICTURE_SIDE = 1600;

async function shrinkPhoto(file: File, longestSide: number): Promise<File> {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, longestSide / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const context = canvas.getContext("2d");
  if (!context) return file;
  // JPEG knows no transparency, and would show it as black.
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const smaller = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.88)
  );
  canvas.width = canvas.height = 0;
  if (!smaller || smaller.size >= file.size) return file;
  return new File([smaller], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
}

/** Checks a file somebody picked, and makes a large photo small enough to send. */
export async function prepareUpload(file: File, purpose: UploadPurpose): Promise<File> {
  const check = checkUpload(file, purpose);
  if (!check.valid) throw new Error(check.error);
  const start = new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer());
  const problem = checkUploadContent(start, check.fileName);
  if (problem) throw new Error(problem);

  const isLargePhoto = check.kind === "image" && file.size > LARGE_PHOTO_BYTES;
  const prepared = isLargePhoto ? await shrinkPhoto(file, LARGE_PHOTO_SIDE).catch(() => file) : file;
  if (prepared.size > MAX_SENT_BYTES) {
    throw new Error(
      `File "${check.fileName}" (${formatUploadFileSize(prepared.size)}) is too large to send. ${
        check.kind === "image" ? "Photos" : "Documents"
      } can be up to ${formatUploadFileSize(MAX_SENT_BYTES)}. Please make it smaller, or split it.`
    );
  }
  return prepared;
}

/** Reads a picture for a unit's "Add Profile" page, and makes a large one small enough to send. */
export async function readUnitPicture(
  file: File
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  if (!isImageUpload(file.type)) {
    throw new Error("Please upload a JPEG, PNG, or WebP image file.");
  }
  if (file.size > 5 * 1024 * 1024) throw new Error("Selection image must be 5 MB or smaller.");
  const picture =
    file.size > MAX_UNIT_PICTURE_BYTES
      ? await shrinkPhoto(file, UNIT_PICTURE_SIDE).catch(() => file)
      : file;
  if (picture.size > MAX_UNIT_PICTURE_BYTES) {
    throw new Error("This picture is too large to send. Please choose a smaller one.");
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Unable to read selected image file."));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(picture);
  });
  return {
    dataUrl,
    base64: dataUrl.slice(dataUrl.indexOf(",") + 1),
    mimeType: normalizeUploadMimeType(picture.type),
  };
}

/** Sends a biodata document. A scanned PDF is sent again with its text, once the server asks. */
export async function uploadBiodataDocument<T>(
  url: string,
  file: File,
  options: { fields: Record<string, string>; errorMessage: string; onScan?: () => void }
): Promise<T> {
  const send = (scannedText?: string) => {
    const body = new FormData();
    body.append("file", file);
    for (const [name, value] of Object.entries(options.fields)) body.append(name, value);
    if (scannedText) body.append("scannedPdfOcrText", scannedText);
    return apiJson<T>(url, { body, errorMessage: options.errorMessage });
  };
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "NEEDS_CLIENT_OCR") throw error;
    options.onScan?.();
    const { readScannedPdf } = await import("@/lib/client/scanned-pdf");
    return send(await readScannedPdf(file));
  }
}
