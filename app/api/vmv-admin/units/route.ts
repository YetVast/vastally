import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { CreateUnitInput } from "@/types/vmv";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const units = await vmvPlatformService.listUnitsForVmvAdmin(auth.ctx);
    return NextResponse.json(
      { units },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    const code = (error as { code?: string }).code;
    return NextResponse.json(
      {
        error: (error as Error).message,
        ...(code ? { code } : {}),
      },
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  let body: CreateUnitInput;
  try {
    const rawBody = (await request.json()) as CreateUnitInput & { unitId?: unknown };
    // Never accept a client-supplied unitId on unit creation.
    const { unitId: _ignoredClientUnitId, ...sanitizedInput } = rawBody;
    void _ignoredClientUnitId;
    body = sanitizedInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = await vmvPlatformService.createUnit(auth.ctx, body);
    return NextResponse.json(result, {
      status: result.deduplicated ? 200 : 201,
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
