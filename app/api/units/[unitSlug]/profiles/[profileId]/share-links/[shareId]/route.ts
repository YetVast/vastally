import { json } from "@/lib/api/responses";
import { readMemberJson, unitMemberRoute } from "@/lib/api/route";
import { profileShareService } from "@/services/profile-share.service";

interface Params {
  unitSlug: string;
  profileId: string;
  shareId: string;
}

/** Changes what an existing link shows; its address and permissions stay the same. */
export const PATCH = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  const body = await readMemberJson(request);
  return json(
    await profileShareService.updateShareLinkContent(ctx, unit, params.profileId, params.shareId, {
      selectedItems: body.selectedItems ?? null,
      savePreferences: body.savePreferences === true,
    })
  );
});

export const DELETE = unitMemberRoute<Params>(async ({ params, ctx, unit }) =>
  json(await profileShareService.revokeShareLink(ctx, unit, params.profileId, params.shareId))
);
