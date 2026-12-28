import { json } from "@/lib/api/responses";
import { readJson, unitAdminRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { allianceService } from "@/services/alliance.service";

/** Shares the contact details with the member who asked, or declines. */
export const PATCH = unitAdminRoute<{ unitSlug: string; requestId: string }>(
  async ({ request, params, unit }) => {
    const { decision } = await readJson(request);
    if (decision !== "SHARE" && decision !== "DECLINE") {
      throw new HttpError(400, 'Decision must be "SHARE" or "DECLINE".');
    }
    await allianceService.answerContactRequest(
      unit,
      decodeURIComponent(params.requestId),
      decision
    );
    return json({ success: true });
  }
);
