import { NextResponse } from "next/server";
import { vmvPlatformService } from "@/services/vmv-platform.service";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const units = await vmvPlatformService.listPublicActiveUnits();
    return NextResponse.json({ units }, { status: 200 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
