import { json } from "@/lib/api/responses";
import { unitMemberRoute } from "@/lib/api/route";
import { profileIngestionService } from "@/services/profile-ingestion.service";

/** Draft profiles from earlier imports that the caller may review. */
export const GET = unitMemberRoute(async ({ ctx, unit }) =>
  json({ drafts: await profileIngestionService.listAccessibleDraftProfiles(ctx.user, unit) })
);
