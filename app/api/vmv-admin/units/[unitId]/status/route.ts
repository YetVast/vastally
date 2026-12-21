import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { UpdateUnitStatusInput } from "@/types/vmv";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/vmv-admin/units/[unitId]/status
 * Transitions a unit's business lifecycle `status` inside `vmv_units/{unitId}`
 * without modifying technical `provisioningState`.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  let body: UpdateUnitStatusInput;
  try {
    body = (await request.json()) as UpdateUnitStatusInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const unit = await vmvPlatformService.transitionUnitStatus(auth.ctx, unitId, body);
    return NextResponse.json(
      { unit },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      {
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
      },
      { status: err.status || 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
