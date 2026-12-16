import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { UnitAdminAssignmentStatus } from "@/types/vmv";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const unitId = request.nextUrl.searchParams.get("unitId") || undefined;
    const status = (request.nextUrl.searchParams.get("status") || undefined) as
      | UnitAdminAssignmentStatus
      | undefined;
    const assignments = await vmvPlatformService.listUnitAdmins(auth.ctx, {
      unitId,
      status,
    });
    return NextResponse.json({ assignments }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  let body: {
    unitId?: string;
    email?: string;
    yvUserId?: string;
    displayName?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const assignment = await vmvPlatformService.assignUnitAdmin(auth.ctx, {
      unitId: String(body.unitId || ""),
      email: String(body.email || ""),
      yvUserId: typeof body.yvUserId === "string" ? body.yvUserId : undefined,
      displayName: typeof body.displayName === "string" ? body.displayName : undefined,
    });
    return NextResponse.json({ assignment }, { status: 201 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
