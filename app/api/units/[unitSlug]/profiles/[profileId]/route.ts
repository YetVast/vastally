import { json } from "@/lib/api/responses";
import { readJson, unitMemberRoute } from "@/lib/api/route";
import { profileService } from "@/services/profile.service";

interface Params {
  unitSlug: string;
  profileId: string;
}

export const PUT = unitMemberRoute<Params>(async ({ request, params, ctx, unit }) => {
  const { name, details } = await readJson(request);
  return json({
    profile: await profileService.updateProfile(
      params.profileId,
      ctx.user,
      { name, details },
      unit
    ),
  });
});

export const DELETE = unitMemberRoute<Params>(async ({ params, ctx, unit }) => {
  await profileService.deleteProfile(params.profileId, ctx.user, unit);
  return json({ success: true, message: "Profile deleted successfully" });
});
