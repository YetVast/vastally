import { NextResponse } from "next/server";
import { adminConfigService } from "@/services/admin-config.service";

/** GET /api/config – public VastAlliance configuration (no auth required) */
export async function GET() {
  try {
    const config = await adminConfigService.getPublicConfig();
    return NextResponse.json({ config }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
