import { json } from "@/lib/api/responses";
import { readJson, vmvAdminRoute } from "@/lib/api/route";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { AddUnitAdminInput, UpdateUnitAdminInput } from "@/types/vmv";

interface Params {
  unitId: string;
}

export const POST = vmvAdminRoute<Params>(async ({ request, params, ctx }) => {
  const input = (await readJson(request)) as unknown as AddUnitAdminInput;
  return json(await vmvPlatformService.addUnitAdmin(ctx, params.unitId, input), 201);
});

export const PATCH = vmvAdminRoute<Params>(async ({ request, params, ctx }) => {
  const input = (await readJson(request)) as unknown as UpdateUnitAdminInput;
  return json(await vmvPlatformService.updateUnitAdmin(ctx, params.unitId, input));
});

export const DELETE = vmvAdminRoute<Params>(async ({ request, params, ctx }) =>
  json(await vmvPlatformService.removeUnitAdmin(ctx, params.unitId, await readJson(request)))
);
