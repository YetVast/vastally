import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { UnitApplicationStatus } from "@/types/vmv";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const status = request.nextUrl.searchParams.get("status") as UnitApplicationStatus | null;
    const applications = await vmvPlatformService.listApplications(
      auth.ctx,
      status || undefined
    );
    return NextResponse.json({ applications }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
