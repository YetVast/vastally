import { json } from "@/lib/api/responses";
import { readJson, text, unitAdminRoute } from "@/lib/api/route";
import { requireModerationStatus } from "@/lib/seeker/status";
import { adminProfilesService } from "@/services/admin-profiles.service";

export const PATCH = unitAdminRoute<{ unitSlug: string; profileId: string }>(
  async ({ request, params, ctx, unit }) => {
    const body = await readJson(request);
    return json(
      await adminProfilesService.updateUnifiedProfileStatus(
        ctx.user,
        unit,
        params.profileId,
        requireModerationStatus(body.status),
        text(body.reason)
      )
    );
  }
);
