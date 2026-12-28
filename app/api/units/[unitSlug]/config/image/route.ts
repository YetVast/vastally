import { fileResponse } from "@/lib/api/responses";
import { unitFileRoute } from "@/lib/api/route";
import { getUnitDataPlane } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import { getDocumentStorage } from "@/lib/storage";

/** The unit's own Bride/Groom picture, when it is kept in document storage. */
export const GET = unitFileRoute(async ({ request, unit }) => {
  const slot = request.nextUrl.searchParams.get("slot");
  if (slot !== "bride" && slot !== "groom") throw new HttpError(400, "Invalid image slot.");

  const config = await getUnitDataPlane(unit).config.getConfig();
  const storagePath =
    slot === "bride"
      ? config?.brideSelectionImageStoragePath
      : config?.groomSelectionImageStoragePath;
  if (!storagePath) throw new HttpError(404, "Image not configured.");

  const file = await getDocumentStorage(unit).getDocument(storagePath);
  if (!file) throw new HttpError(404, "Image file not found.");
  return fileResponse(
    { buffer: file.buffer, contentType: file.mimeType || "image/png", fileName: file.fileName },
    { cacheSeconds: 300 }
  );
});
