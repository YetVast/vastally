import { json } from "@/lib/api/responses";
import { readJson, text, unitMemberRoute } from "@/lib/api/route";
import { assertAddProfileAllowed } from "@/lib/vmv/unit-features";
import { sanitizeSeekerForClient } from "@/services/profile-ingestion.service";
import { seekerService } from "@/services/seeker.service";

export const GET = unitMemberRoute(async ({ ctx, unit, isAdmin }) => {
  const seekers = isAdmin
    ? await seekerService.listSeekers(ctx.user, unit)
    : await seekerService.listOwnSeekers(ctx.user, unit);
  return json({ seekers: seekers.map(sanitizeSeekerForClient) });
});

/** Creates a candidate profile from the "enter details" form. */
export const POST = unitMemberRoute(async ({ request, ctx, unit, isAdmin }) => {
  assertAddProfileAllowed(unit, isAdmin);
  const body = await readJson(request);
  const { deduplicated, ...seeker } = await seekerService.createSeeker(
    ctx.user,
    {
      profileType: body.profileType as "BRIDE" | "GROOM",
      firstName: body.firstName as string,
      surname: body.surname as string,
      dateOfBirth: body.dateOfBirth as string,
      timeOfBirth: body.timeOfBirth as string,
      seekerEmail: body.seekerEmail as string | undefined,
      visibility: body.visibility === "PRIVATE" ? "PRIVATE" : "PUBLIC",
      idempotencyKey: text(body.idempotencyKey),
    },
    { unit }
  );
  return json(
    { seeker, ...(deduplicated ? { deduplicated: true } : {}) },
    deduplicated ? 200 : 201
  );
});
