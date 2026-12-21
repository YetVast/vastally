import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { ManageUnitAdminInput } from "@/types/vmv";

export const dynamic = "force-dynamic";

/**
 * GET /api/vmv-admin/units/[unitId]/admins
 * Lists embedded UnitAdmin entries stored in `vmv_units/{unitId}.unitAdmins`.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  try {
    const unitAdmins = await vmvPlatformService.listUnitAdminsForUnit(auth.ctx, unitId);
    return NextResponse.json(
      { unitAdmins },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

/**
 * POST /api/vmv-admin/units/[unitId]/admins
 * Assigns a UnitAdmin inside `vmv_units/{unitId}.unitAdmins`.
 * Never trusts client-supplied assignedByYvUserId or role elevation fields.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  let body: ManageUnitAdminInput;
  try {
    body = (await request.json()) as ManageUnitAdminInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = await vmvPlatformService.addOrAssignUnitAdmin(auth.ctx, unitId, body);
    return NextResponse.json(result, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

/**
 * PATCH /api/vmv-admin/units/[unitId]/admins
 * Updates, suspends, reactivates, or revokes a single UnitAdmin entry inside `vmv_units/{unitId}`.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  let body: ManageUnitAdminInput;
  try {
    body = (await request.json()) as ManageUnitAdminInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = await vmvPlatformService.updateUnitAdminAssignment(auth.ctx, unitId, body);
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

/**
 * DELETE /api/vmv-admin/units/[unitId]/admins?assignmentId=...
 * Removes a UnitAdmin entry from `vmv_units/{unitId}.unitAdmins` only.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ unitId: string }> }
) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const { unitId } = await params;
  const assignmentId = request.nextUrl.searchParams.get("assignmentId") || "";

  try {
    const result = await vmvPlatformService.removeUnitAdmin(auth.ctx, unitId, assignmentId);
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
