import { json } from "@/lib/api/responses";
import { readJson, unitAdminRoute } from "@/lib/api/route";
import { vmvSeekerService } from "@/services/vmv-seeker.service";

/** Approves, suspends (or declines) and reactivates a registration. */
export const PATCH = unitAdminRoute<{ unitSlug: string; seekerId: string }>(
  async ({ request, params, ctx, unit }) => {
    const { action, reason } = await readJson(request);
    const seekerId = decodeURIComponent(params.seekerId);
    return json({
      seeker: await vmvSeekerService.updateSeekerStatusByUnitAdmin(
        ctx,
        unit,
        seekerId,
        action,
        reason
      ),
    });
  }
);
