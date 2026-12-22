import { NextResponse } from "next/server";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

export async function GET() {
  try {
    const units = await vmvPlatformService.listPublicActiveUnits();
    return NextResponse.json({ units }, { status: 200, headers: NO_STORE });
  } catch (error) {
    const err = error as Error & { status?: number; code?: string };
    return NextResponse.json(
      { error: err.message, ...(err.code ? { code: err.code } : {}) },
      { status: err.status || 500, headers: NO_STORE }
    );
  }
}
