import { json } from "@/lib/api/responses";
import { vmvAdminRoute } from "@/lib/api/route";
import { vmvPlatformService } from "@/services/vmv-platform.service";

/** Resumes setting up a unit's storage where it stopped; nothing already saved is lost. */
export const POST = vmvAdminRoute<{ unitId: string }>(async ({ params, ctx }) =>
  json(await vmvPlatformService.retryUnitProvisioning(ctx, params.unitId))
);
