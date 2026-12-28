import { json } from "@/lib/api/responses";
import { unitAdminRoute } from "@/lib/api/route";
import { parseModerationStatusParam } from "@/lib/seeker/status";
import { adminProfilesService } from "@/services/admin-profiles.service";

const PROFILE_TYPES = { bride: "Bride", groom: "Groom" } as const;
const CREATORS = { unitadmin: "UnitAdmin", admin: "UnitAdmin", seeker: "Seeker" } as const;

function pick<T extends object>(options: T, value: string | null): T[keyof T] | "" {
  const key = value?.trim().toLowerCase() ?? "";
  return Object.hasOwn(options, key) ? options[key as keyof T] : "";
}

export const GET = unitAdminRoute(async ({ request, ctx, unit }) => {
  const query = request.nextUrl.searchParams;
  return json(
    await adminProfilesService.listUnifiedProfiles(ctx.user, unit, {
      status: parseModerationStatusParam(query.get("status")) || "",
      profileType: pick(PROFILE_TYPES, query.get("profileType")),
      createdBy: pick(CREATORS, query.get("createdBy")),
      search: query.get("search") || "",
      page: Number.parseInt(query.get("page") ?? "", 10) || 1,
      limit: Number.parseInt(query.get("limit") ?? "", 10) || 10,
    })
  );
});
