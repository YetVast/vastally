import { json } from "@/lib/api/responses";
import { readJson, signedInRoute } from "@/lib/api/route";
import { vmvPlatformService } from "@/services/vmv-platform.service";

interface Params {
  unitId: string;
}

// The service checks that the caller administers this unit.
export const GET = signedInRoute<Params>(async ({ params, ctx }) =>
  json({ unit: await vmvPlatformService.getUnitForEditor(ctx, params.unitId) })
);

export const PATCH = signedInRoute<Params>(async ({ request, params, ctx }) =>
  json(
    await vmvPlatformService.updateUnitByUnitAdmin(ctx, params.unitId, await readJson(request))
  )
);
