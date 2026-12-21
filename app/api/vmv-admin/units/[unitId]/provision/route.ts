import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

/**
 * POST /api/vmv-admin/units/[unitId]/provision
 * Resumes/retries central storage provisioning and activation for an existing unit
 * without deleting persisted records or previously uploaded files.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  try {
    const result = await vmvPlatformService.retryUnitProvisioning(auth.ctx, unitId);
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const err = error as Error & {
      status?: number;
      code?: string;
      unitId?: string;
      detailsUrl?: string;
      recoverable?: boolean;
      provisioningStatus?: string;
      stage?: string;
    };
    const status = err.status || 500;
    return NextResponse.json(
      {
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.unitId ? { unitId: err.unitId } : {}),
        ...(err.detailsUrl ? { detailsUrl: err.detailsUrl } : {}),
        ...(err.recoverable !== undefined ? { recoverable: err.recoverable } : {}),
        ...(err.provisioningStatus ? { provisioningStatus: err.provisioningStatus } : {}),
        ...(err.stage ? { stage: err.stage } : {}),
      },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
