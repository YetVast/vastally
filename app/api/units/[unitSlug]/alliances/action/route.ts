import { json } from "@/lib/api/responses";
import { readMemberJson, text, unitMemberRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { allianceService } from "@/services/alliance.service";
import { ALLIANCE_ACTIONS } from "@/types/alliance";

export const POST = unitMemberRoute(async ({ request, ctx, unit }) => {
  const body = await readMemberJson(request);
  const requestedAction = text(body.action)?.trim().toUpperCase();
  const action = ALLIANCE_ACTIONS.find((candidate) => candidate === requestedAction);
  if (!action) throw new HttpError(400, "Invalid Alliance action.", "INVALID_ACTION");

  return json(
    await allianceService.performAction(ctx, unit, {
      action,
      actorProfileId: text(body.actorProfileId) ?? "",
      targetProfileId: text(body.targetProfileId) ?? "",
    })
  );
});
