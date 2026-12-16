import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { isUnitAdminRole } from "@/lib/auth/rbac";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  if (!isUnitAdminRole(resolved.context.platformRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const slug = request.nextUrl.searchParams.get("slug") || "";
  const excludeUnitId = request.nextUrl.searchParams.get("excludeUnitId") || undefined;

  const result = await vmvPlatformService.checkSlugAvailability(slug, excludeUnitId);
  return NextResponse.json(result, { status: 200 });
}
