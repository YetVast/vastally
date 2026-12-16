import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { CreateUnitInput } from "@/types/vmv";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const units = await vmvPlatformService.listUnitsForVmvAdmin(auth.ctx);
    return NextResponse.json({ units }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  let body: CreateUnitInput;
  try {
    body = (await request.json()) as CreateUnitInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = await vmvPlatformService.createUnit(auth.ctx, body);
    return NextResponse.json(result, { status: result.deduplicated ? 200 : 201 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
