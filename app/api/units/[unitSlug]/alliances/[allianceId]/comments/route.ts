import { json } from "@/lib/api/responses";
import { readMemberJson, text, unitMemberRoute } from "@/lib/api/route";
import { allianceService } from "@/services/alliance.service";

interface Params {
  unitSlug: string;
  allianceId: string;
}

export const POST = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  const message = text((await readMemberJson(request)).message) ?? "";
  return json(await allianceService.addPrivateComment(ctx, unit, params.allianceId, message), 201);
});
