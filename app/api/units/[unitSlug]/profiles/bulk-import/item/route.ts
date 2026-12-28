import { json } from "@/lib/api/responses";
import { readForm, text, toUpload, unitMemberRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { limitRequests } from "@/lib/utils/rate-limit";
import { assertAddProfileAllowed } from "@/lib/vmv/unit-features";
import { profileIngestionService } from "@/services/profile-ingestion.service";

/** Seconds. Reading the text in a picture can take a while. */
export const maxDuration = 60;

/** Imports one file of a bulk import, so one bad file never stops the rest. */
export const POST = unitMemberRoute(async ({ request, ctx, unit, isAdmin }) => {
  assertAddProfileAllowed(unit, isAdmin);
  limitRequests("import", ctx.user.yvUserId);
  const form = await readForm(request);
  const file = form.get("file");
  if (!(file instanceof File)) {
    throw new HttpError(400, "Missing file field in bulk import item request.");
  }
  return json(
    await profileIngestionService.processBulkImportFile(
      ctx.user,
      {
        file: await toUpload(file),
        batchId: text(form.get("batchId"))?.trim().slice(0, 80) || undefined,
        clientScannedPdfText: text(form.get("scannedPdfOcrText")),
      },
      { unit }
    )
  );
});
