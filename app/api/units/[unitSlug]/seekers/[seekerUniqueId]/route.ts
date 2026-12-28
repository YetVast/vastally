import { json } from "@/lib/api/responses";
import { readJson, unitMemberRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { requireModerationStatus } from "@/lib/seeker/status";
import { sanitizeSeekerForClient } from "@/services/profile-ingestion.service";
import { seekerService } from "@/services/seeker.service";
import type { StructuredBiodata } from "@/types/biodata";

interface Params {
  unitSlug: string;
  seekerUniqueId: string;
}

export const GET = unitMemberRoute<Params>(async ({ params, ctx, unit }) =>
  json({
    seeker: sanitizeSeekerForClient(
      await seekerService.getSeekerForEdit(params.seekerUniqueId, ctx.user, unit)
    ),
  })
);

/** Saves reviewed biodata. */
export const PUT = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  const { biodata, profileType, dateOfBirth, timeOfBirth } = await readJson(request);
  if (!biodata) throw new HttpError(400, "biodata payload is required.");
  const seeker = await seekerService.updateSeekerBiodata(
    params.seekerUniqueId,
    ctx.user,
    biodata as StructuredBiodata,
    unit,
    { profileType, dateOfBirth, timeOfBirth }
  );
  return json({ seeker: sanitizeSeekerForClient(seeker) });
});

export const PATCH = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  const status = requireModerationStatus((await readJson(request)).status);
  return json(await seekerService.updateSeekerStatus(params.seekerUniqueId, ctx.user, status, unit));
});

export const DELETE = unitMemberRoute<Params>(async ({ params, ctx, unit }) =>
  json(await seekerService.deleteSeeker(params.seekerUniqueId, ctx.user, unit))
);
