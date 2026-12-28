import { json } from "@/lib/api/responses";
import { readMemberJson, text, unitMemberRoute } from "@/lib/api/route";
import { allianceService } from "@/services/alliance.service";

export const POST = unitMemberRoute<{ unitSlug: string; profileId: string }>(
  async ({ request, params, ctx, unit }) => {
    const message = text((await readMemberJson(request)).message) ?? "";
    return json(
      await allianceService.addPrivateNoteForProfile(ctx, unit, params.profileId, message),
      201
    );
  }
);
