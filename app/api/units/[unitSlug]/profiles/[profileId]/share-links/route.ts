import { json } from "@/lib/api/responses";
import { readMemberJson, text, unitMemberRoute } from "@/lib/api/route";
import { readExpiry } from "@/lib/seeker/share";
import { limitRequests } from "@/lib/utils/rate-limit";
import { profileShareService } from "@/services/profile-share.service";

interface Params {
  unitSlug: string;
  profileId: string;
}

/** The caller's own active links for a profile. Never returns tokens or token hashes. */
export const GET = unitMemberRoute<Params>(async ({ params, ctx, unit }) => {
  const [activeLinks, shareProfilePreferences] = await Promise.all([
    profileShareService.listActiveShareLinks(ctx, unit, params.profileId),
    profileShareService.getSavedSharePreferences(ctx, unit),
  ]);
  return json({ activeLinks, activeCount: activeLinks.length, shareProfilePreferences });
});

export const POST = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  limitRequests("shareLink", ctx.user.yvUserId);
  const body = await readMemberJson(request);
  if (body.mode === "record_share") {
    return json(await profileShareService.recordAuthorProfileShare(ctx, unit, params.profileId));
  }
  return json(
    await profileShareService.createPublicNoteShareLink(ctx, unit, params.profileId, {
      allowPublicNotes: body.allowPublicNotes !== false,
      selectedItems: body.selectedItems ?? undefined,
      replaceShareId: text(body.replaceShareId) ?? null,
      savePreferences: body.savePreferences === true,
      expiresInDays: readExpiry(body.expiresInDays),
    }),
    201
  );
});

/** Revokes every active link the caller made for this profile. */
export const DELETE = unitMemberRoute<Params>(async ({ params, ctx, unit }) =>
  json(await profileShareService.revokeAllShareLinks(ctx, unit, params.profileId))
);
