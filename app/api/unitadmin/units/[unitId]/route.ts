import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    return NextResponse.json(
      {
        error: resolved.sessionRevoked
          ? "Session expired. Please sign in again."
          : "Authentication required",
      },
      { status: 401, headers: NO_STORE }
    );
  }

  const { unitId } = await params;
  try {
    const unit = await vmvPlatformService.getUnitForEditor(resolved.context, unitId);
    return NextResponse.json({ unit }, { status: 200, headers: NO_STORE });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: NO_STORE }
    );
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
          ? "Session expired. Please sign in again."
          : "Authentication required",
      },
      { status: 401, headers: NO_STORE }
    );
  }

  const { unitId } = await params;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const result = await vmvPlatformService.updateUnitByUnitAdmin(
      resolved.context,
      unitId,
      body
    );
    return NextResponse.json(result, { status: 200, headers: NO_STORE });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: NO_STORE }
    );
  }
}
