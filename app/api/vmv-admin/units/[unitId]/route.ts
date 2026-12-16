import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { UpdateUnitInput } from "@/types/vmv";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  try {
    const unit = await vmvPlatformService.getUnitForEditor(auth.ctx, unitId, {
      requireVmvAdmin: true,
    });
    return NextResponse.json({ unit }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  let body: UpdateUnitInput;
  try {
    body = (await request.json()) as UpdateUnitInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = await vmvPlatformService.updateUnitByVmvAdmin(auth.ctx, unitId, body);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
