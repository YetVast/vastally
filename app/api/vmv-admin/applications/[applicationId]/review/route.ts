import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ applicationId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { applicationId } = await params;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = await vmvPlatformService.reviewApplication(auth.ctx, applicationId, {
      action: body.action as "MARK_UNDER_REVIEW" | "APPROVE" | "REJECT" | "ACTIVATE",
      slug: typeof body.slug === "string" ? body.slug : undefined,
      name: typeof body.name === "string" ? body.name : undefined,
      displayName: typeof body.displayName === "string" ? body.displayName : undefined,
      unitAdminEmail: typeof body.unitAdminEmail === "string" ? body.unitAdminEmail : undefined,
      unitAdminUserId: typeof body.unitAdminUserId === "string" ? body.unitAdminUserId : undefined,
      unitAdminName: typeof body.unitAdminName === "string" ? body.unitAdminName : undefined,
      activateUnit: typeof body.activateUnit === "boolean" ? body.activateUnit : undefined,
      reviewNotes: typeof body.reviewNotes === "string" ? body.reviewNotes : undefined,
      rejectionReason: typeof body.rejectionReason === "string" ? body.rejectionReason : undefined,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
