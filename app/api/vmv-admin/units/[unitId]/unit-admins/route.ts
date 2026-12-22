import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { toUnitAdminAssignmentRecord } from "@/lib/db/vmv-document-helpers";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { AddUnitAdminInput, UpdateUnitAdminInput } from "@/types/vmv";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

function errorResponse(error: unknown) {
  const err = error as Error & { status?: number; code?: string };
  return NextResponse.json(
    {
      error: err.message || "Operation failed.",
      ...(err.code ? { code: err.code } : {}),
    },
    { status: err.status || 500, headers: NO_STORE }
  );
}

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
    const unitAdmins = (unit.unitAdmins || []).map((entry) =>
      toUnitAdminAssignmentRecord(unit, entry)
    );
    return NextResponse.json({ unitId: unit.unitId, unitAdmins }, { status: 200, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  let body: AddUnitAdminInput;
  try {
    body = (await request.json()) as AddUnitAdminInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers: NO_STORE });
  }

  try {
    const result = await vmvPlatformService.addUnitAdmin(auth.ctx, unitId, body);
    return NextResponse.json(result, { status: 201, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  let body: UpdateUnitAdminInput;
  try {
    body = (await request.json()) as UpdateUnitAdminInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400, headers: NO_STORE });
  }

  try {
    const result = await vmvPlatformService.updateUnitAdmin(auth.ctx, unitId, body);
    return NextResponse.json(result, { status: 200, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  let body: { targetYvUserId?: string | null; targetEmail?: string | null } = {};
  try {
    body = (await request.json()) as {
      targetYvUserId?: string | null;
      targetEmail?: string | null;
    };
  } catch {
    body = {
      targetYvUserId: request.nextUrl.searchParams.get("yvUserId"),
      targetEmail: request.nextUrl.searchParams.get("email"),
    };
  }

  try {
    const result = await vmvPlatformService.removeUnitAdmin(auth.ctx, unitId, body);
    return NextResponse.json(result, { status: 200, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}
