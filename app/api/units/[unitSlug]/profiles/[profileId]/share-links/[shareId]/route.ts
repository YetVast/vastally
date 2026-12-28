import { json } from "@/lib/api/responses";
import { readMemberJson, unitMemberRoute } from "@/lib/api/route";
import { readExpiry } from "@/lib/seeker/share";
import { profileShareService } from "@/services/profile-share.service";

interface Params {
  unitSlug: string;
  profileId: string;
  shareId: string;
}

/** Changes what a link shows and how long it works. Its address and permissions stay the same. */
export const PATCH = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  const body = await readMemberJson(request);
  return json(
    await profileShareService.updateShareLinkContent(ctx, unit, params.profileId, params.shareId, {
      selectedItems: body.selectedItems,
      savePreferences: body.savePreferences === true,
      expiresInDays: readExpiry(body.expiresInDays),
    })
  );
});

export const DELETE = unitMemberRoute<Params>(async ({ params, ctx, unit }) =>
  json(await profileShareService.revokeShareLink(ctx, unit, params.profileId, params.shareId))
);
