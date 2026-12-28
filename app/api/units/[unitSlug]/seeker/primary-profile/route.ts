import { json } from "@/lib/api/responses";
import { readMemberJson, text, unitMemberRoute } from "@/lib/api/route";
import { choosePrimaryProfile } from "@/services/own-profiles.service";

/** Chooses which of the member's own profiles Matches starts from. */
export const PATCH = unitMemberRoute(async ({ request, ctx, unit }) => {
  const profileId = text((await readMemberJson(request)).profileId) ?? "";
  return json(await choosePrimaryProfile(ctx, unit, profileId));
});
