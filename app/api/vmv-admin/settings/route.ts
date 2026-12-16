import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const settings = await vmvPlatformService.getPlatformSettings();
    return NextResponse.json({ settings }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const settings = await vmvPlatformService.updatePlatformSettings(auth.ctx, body);
    return NextResponse.json({ settings }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
