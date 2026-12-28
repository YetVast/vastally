import { json } from "@/lib/api/responses";
import { readJson, vmvAdminRoute } from "@/lib/api/route";
import { vmvPlatformService } from "@/services/vmv-platform.service";

/** Activates, suspends, rejects or archives a unit without touching its storage set-up. */
export const PATCH = vmvAdminRoute<{ unitId: string }>(async ({ request, params, ctx }) => {
  const { status } = await readJson(request);
  return json({ unit: await vmvPlatformService.transitionUnitStatus(ctx, params.unitId, status) });
});
