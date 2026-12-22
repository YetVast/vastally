import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { isUnitAdminRole } from "@/lib/auth/rbac";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(request: NextRequest) {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    return NextResponse.json(
      { error: "Authentication required" },
      { status: 401, headers: NO_STORE }
    );
  }
  if (!isUnitAdminRole(resolved.context.platformRole)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  }

  const slug = request.nextUrl.searchParams.get("slug") || "";
  const excludeUnitId = request.nextUrl.searchParams.get("excludeUnitId") || undefined;

  try {
    const result = await vmvPlatformService.checkSlugAvailability(slug, excludeUnitId);
    return NextResponse.json(result, { status: 200, headers: NO_STORE });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: NO_STORE }
    );
  }
}
