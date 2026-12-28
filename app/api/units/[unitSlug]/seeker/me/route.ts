import { json } from "@/lib/api/responses";
import { readJson, text, unitMemberRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { toPublicUnitSummary } from "@/lib/vmv/unit-resolver";
import { vmvSeekerService } from "@/services/vmv-seeker.service";

export const GET = unitMemberRoute(({ ctx, unit, seeker, unitContext }) =>
  json({
    seeker: seeker ? vmvSeekerService.toSelfDto(seeker) : null,
    unitContext: unitContext ?? null,
    unitRole: ctx.unitRole,
    unit: toPublicUnitSummary(unit),
  })
);

/** Updates the member's display name and/or saved sharing preferences; the rest is untouched. */
export const PATCH = unitMemberRoute(async ({ request, ctx, unit, seeker }) => {
  if (!seeker) {
    throw new HttpError(403, "No active Seeker registration context in this unit.");
  }
  const body = await readJson(request);
  let updated = vmvSeekerService.toSelfDto(seeker);
  if ("displayName" in body || !("shareProfilePreferences" in body)) {
    updated = await vmvSeekerService.updateOwnSeekerProfile(ctx, unit, seeker.seekerId, {
      displayName: text(body.displayName) ?? null,
    });
  }
  if ("shareProfilePreferences" in body) {
    updated = await vmvSeekerService.updateOwnSharePreferences(
      ctx,
      unit,
      seeker.seekerId,
      body.shareProfilePreferences
    );
  }
  return json({ seeker: updated });
});
