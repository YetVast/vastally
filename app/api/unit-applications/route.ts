import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export async function GET() {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const applications = await vmvPlatformService.listOwnApplications(resolved.context.user);
    return NextResponse.json({ applications }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

export async function POST(request: NextRequest) {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const application = await vmvPlatformService.submitUnitApplication(resolved.context.user, {
      proposedName: String(body.proposedName || ""),
      proposedDisplayName:
        typeof body.proposedDisplayName === "string" ? body.proposedDisplayName : undefined,
      proposedSlug: String(body.proposedSlug || ""),
      contactPhone: String(body.contactPhone || ""),
      organizationName:
        typeof body.organizationName === "string" ? body.organizationName : undefined,
      communityOrRegion:
        typeof body.communityOrRegion === "string" ? body.communityOrRegion : undefined,
      notes: typeof body.notes === "string" ? body.notes : undefined,
    });
    return NextResponse.json({ application }, { status: 201 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
