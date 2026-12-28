import { json } from "@/lib/api/responses";
import { readMemberJson, text, unitMemberRoute } from "@/lib/api/route";
import { allianceService } from "@/services/alliance.service";

interface Params {
  unitSlug: string;
  allianceId: string;
  entryId: string;
}

export const PATCH = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  const message = text((await readMemberJson(request)).message) ?? "";
  return json(
    await allianceService.updatePrivateComment(
      ctx,
      unit,
      params.allianceId,
      params.entryId,
      message
    )
  );
});

export const DELETE = unitMemberRoute<Params>(async ({ params, ctx, unit }) =>
  json(await allianceService.deletePrivateComment(ctx, unit, params.allianceId, params.entryId))
);
