import { json } from "@/lib/api/responses";
import { unitAdminRoute } from "@/lib/api/route";
import { allianceService } from "@/services/alliance.service";

/** Members waiting for the contact details of a candidate without a family account. */
export const GET = unitAdminRoute(async ({ unit }) =>
  json({ requests: await allianceService.listContactRequests(unit) })
);
