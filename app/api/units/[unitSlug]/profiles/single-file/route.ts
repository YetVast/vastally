import { json } from "@/lib/api/responses";
import { readForm, text, toUpload, unitMemberRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { limitRequests } from "@/lib/utils/rate-limit";
import { assertAddProfileAllowed } from "@/lib/vmv/unit-features";
import { profileIngestionService } from "@/services/profile-ingestion.service";

/** Seconds. Reading the text in a picture can take a while. */
export const maxDuration = 60;

/** Creates one profile from exactly one image, PDF or Word file. */
export const POST = unitMemberRoute(async ({ request, ctx, unit, isAdmin }) => {
  assertAddProfileAllowed(unit, isAdmin);
  limitRequests("import", ctx.user.yvUserId);
  const form = await readForm(request);
  const files = [...form.getAll("file"), ...form.getAll("files[]")].filter(
    (value) => value instanceof File
  );
  if (files.length === 0) throw new HttpError(400, "Please select exactly one file to upload.");
  if (files.length > 1) {
    throw new HttpError(
      400,
      "Single-profile upload accepts exactly ONE file. Use Add Multiple Profiles for bulk upload."
    );
  }

  const result = await profileIngestionService.createProfileFromSingleFile(
    ctx.user,
    {
      profileType: form.get("profileType"),
      file: await toUpload(files[0]),
      visibility: form.get("visibility") === "PRIVATE" ? "PRIVATE" : "PUBLIC",
      clientScannedPdfText: text(form.get("scannedPdfOcrText")),
      idempotencyKey: text(form.get("idempotencyKey")),
    },
    { unit }
  );
  return json(result, result.deduplicated ? 200 : 201);
});
