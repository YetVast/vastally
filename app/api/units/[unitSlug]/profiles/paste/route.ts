import { json } from "@/lib/api/responses";
import { readJson, text, unitMemberRoute } from "@/lib/api/route";
import { limitRequests } from "@/lib/utils/rate-limit";
import { assertAddProfileAllowed } from "@/lib/vmv/unit-features";
import { profileIngestionService } from "@/services/profile-ingestion.service";

/** Creates one profile from pasted biodata text. */
export const POST = unitMemberRoute(async ({ request, ctx, unit, isAdmin }) => {
  assertAddProfileAllowed(unit, isAdmin);
  limitRequests("import", ctx.user.yvUserId);
  const body = await readJson(request);
  const result = await profileIngestionService.createProfileFromPasteText(
    ctx.user,
    {
      profileType: body.profileType,
      text: body.text,
      visibility: body.visibility === "PRIVATE" ? "PRIVATE" : "PUBLIC",
      idempotencyKey: text(body.idempotencyKey),
    },
    { unit }
  );
  return json(result, result.deduplicated ? 200 : 201);
});
