import { NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const overview = await vmvPlatformService.getDashboardOverview(auth.ctx);
    return NextResponse.json({ overview }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
