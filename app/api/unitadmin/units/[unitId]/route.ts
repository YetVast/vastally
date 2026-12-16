import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    return NextResponse.json(
      {
        error: resolved.sessionRevoked
          ? "Session expired or revoked. Please sign in again."
          : "Authentication required",
      },
      { status: 401 }
    );
  }

  const { unitId } = await params;
  try {
    const unit = await vmvPlatformService.getUnitForEditor(resolved.context, unitId);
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
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    return NextResponse.json(
      {
        error: resolved.sessionRevoked
          ? "Session expired or revoked. Please sign in again."
          : "Authentication required",
      },
      { status: 401 }
    );
  }

  const { unitId } = await params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  try {
    const result = await vmvPlatformService.updateUnitByUnitAdmin(
      resolved.context,
      unitId,
      body
    );
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
