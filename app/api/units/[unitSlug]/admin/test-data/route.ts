import { json } from "@/lib/api/responses";
import { readJson, text, unitAdminRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import {
  assertSafeTestDataEnvironment,
  isProductionDeployment,
} from "@/lib/test-data/environment";
import { isValidTestDataModuleId } from "@/lib/test-data/modules";
import { testSeedService } from "@/services/test-seed.service";

/** Adds or removes sample data. Refused outside development and isolated test databases. */
export const POST = unitAdminRoute(async ({ request, ctx, unit }) => {
  if (isProductionDeployment()) throw new HttpError(404, "Not found");
  assertSafeTestDataEnvironment();

  const body = await readJson(request);
  const moduleId = text(body.module);
  if (!isValidTestDataModuleId(moduleId)) {
    throw new HttpError(400, "Unknown or missing test-data module.");
  }
  if (body.action !== "seed" && body.action !== "cleanup") {
    throw new HttpError(400, 'Unsupported action. Expected "seed" or "cleanup".');
  }

  const result =
    body.action === "seed"
      ? await testSeedService.seedModuleAsAdmin(moduleId, ctx.user, unit)
      : await testSeedService.cleanupModuleAsAdmin(moduleId, ctx.user, unit);
  return json({ result, status: await testSeedService.getModuleStatus(moduleId, ctx.user, unit) });
});
