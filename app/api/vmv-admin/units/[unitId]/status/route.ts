import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/vmv-admin/units/[unitId]/status
 * Transitions a unit's business lifecycle `status` inside `vmv_units/{unitId}`
 * without modifying technical `provisioningState` or `storageConfig`.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  let body: { status?: unknown };
  try {
    body = (await request.json()) as { status?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const unit = await vmvPlatformService.transitionUnitStatus(auth.ctx, unitId, body?.status);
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
