import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ assignmentId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { assignmentId } = await params;
  let body: {
    action?: "SUSPEND" | "REVOKE" | "REACTIVATE" | "REASSIGN";
    targetUnitId?: string;
    reason?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const assignment = await vmvPlatformService.updateUnitAdminAssignment(
      auth.ctx,
      assignmentId,
      {
        action: body.action as "SUSPEND" | "REVOKE" | "REACTIVATE" | "REASSIGN",
        targetUnitId: body.targetUnitId,
        reason: body.reason,
      }
    );
    return NextResponse.json({ assignment }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
