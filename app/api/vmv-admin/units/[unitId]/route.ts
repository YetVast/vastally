import { json } from "@/lib/api/responses";
import { readJson, vmvAdminRoute } from "@/lib/api/route";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { UpdateUnitInput } from "@/types/vmv";

interface Params {
  unitId: string;
}

export const GET = vmvAdminRoute<Params>(async ({ params, ctx }) =>
  json({
    unit: await vmvPlatformService.getUnitForEditor(ctx, params.unitId, { requireVmvAdmin: true }),
  })
);

export const PATCH = vmvAdminRoute<Params>(async ({ request, params, ctx }) =>
  json(
    await vmvPlatformService.updateUnitByVmvAdmin(
      ctx,
      params.unitId,
      (await readJson(request)) as unknown as UpdateUnitInput
    )
  )
);
