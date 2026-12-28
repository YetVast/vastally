import { requirePublicUnit } from "@/lib/api/access";
import { json } from "@/lib/api/responses";
import { publicRoute } from "@/lib/api/route";
import { getUnitDataPlane } from "@/lib/db";
import { HttpError } from "@/lib/errors";

export const GET = publicRoute<{ unitSlug: string }>(async ({ request, params }) => {
  const unit = await requirePublicUnit(params.unitSlug);
  if (unit.features.publicFeedEnabled === false) {
    throw new HttpError(403, "Public feed is currently disabled for this unit.");
  }

  const query = request.nextUrl.searchParams;
  return json(
    await getUnitDataPlane(unit).profiles.listPublicProfiles({
      search: query.get("search") || undefined,
      page: Number.parseInt(query.get("page") ?? "", 10) || 1,
      limit: Number.parseInt(query.get("limit") ?? "", 10) || 12,
    })
  );
});
