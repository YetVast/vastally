import { json } from "@/lib/api/responses";
import { readJson, vmvAdminRoute } from "@/lib/api/route";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { CreateUnitInput } from "@/types/vmv";

export const GET = vmvAdminRoute(async ({ ctx }) =>
  json({ units: await vmvPlatformService.listUnitsForVmvAdmin(ctx) })
);

export const POST = vmvAdminRoute(async ({ request, ctx }) => {
  const result = await vmvPlatformService.createUnit(
    ctx,
    (await readJson(request)) as unknown as CreateUnitInput
  );
  return json(result, result.deduplicated ? 200 : 201);
});
