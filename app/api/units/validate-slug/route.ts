import { json } from "@/lib/api/responses";
import { signedInRoute } from "@/lib/api/route";
import { isUnitAdminRole } from "@/lib/auth/rbac";
import { HttpError } from "@/lib/errors";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const GET = signedInRoute(async ({ request, ctx }) => {
  if (!isUnitAdminRole(ctx.platformRole)) throw new HttpError(403, "Forbidden");
  const query = request.nextUrl.searchParams;
  return json(
    await vmvPlatformService.checkSlugAvailability(
      query.get("slug") || "",
      query.get("excludeUnitId") || undefined
    )
  );
});
