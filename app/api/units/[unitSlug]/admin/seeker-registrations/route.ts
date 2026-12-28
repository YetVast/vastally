import { json } from "@/lib/api/responses";
import { readJson, text, unitAdminRoute } from "@/lib/api/route";
import { HttpError } from "@/lib/errors";
import { vmvSeekerService } from "@/services/vmv-seeker.service";
import {
  VMV_SEEKER_REGISTRATION_SOURCES,
  VMV_SEEKER_STATUSES,
} from "@/types/vmv-seeker";

export const GET = unitAdminRoute(async ({ request, ctx, unit }) => {
  const query = request.nextUrl.searchParams;
  const statusParam = query.get("status")?.trim();
  const sourceParam = query.get("source")?.trim();
  const status = VMV_SEEKER_STATUSES.find((value) => value === statusParam);
  const registrationSource = VMV_SEEKER_REGISTRATION_SOURCES.find((value) => value === sourceParam);
  if (statusParam && !status) throw new HttpError(400, "Invalid status filter.");
  if (sourceParam && !registrationSource) {
    throw new HttpError(400, "Invalid registrationSource filter.");
  }

  const seekers = await vmvSeekerService.listSeekersForUnitAdmin(ctx, unit, {
    search: query.get("search")?.trim() || undefined,
    status,
    registrationSource,
  });
  return json({ unitId: unit.unitId, unitSlug: unit.slug, seekers });
});

export const POST = unitAdminRoute(async ({ request, ctx, unit }) => {
  // Only these two fields are read; identity, role, unit and status are decided by the server.
  const body = await readJson(request);
  const seeker = await vmvSeekerService.createPendingSeekerByUnitAdmin(ctx, unit, {
    email: text(body.email) ?? "",
    displayName: text(body.displayName),
  });
  return json({ seeker }, 201);
});
