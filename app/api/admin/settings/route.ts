import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { adminConfigService } from "@/services/admin-config.service";

/** GET /api/admin/settings – get VastAlliance config (admin only) */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const config = await adminConfigService.getConfig(user);
    return NextResponse.json({ config }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}

/** POST /api/admin/settings – update VastAlliance config (admin only) */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  try {
    const body = await request.json();
    if (body && body.displayName !== undefined) {
      return NextResponse.json(
        { error: "VastAlliance Display Name is locked and cannot be modified in this phase." },
        { status: 400 }
      );
    }
    const config = await adminConfigService.updateConfig(user, body);
    return NextResponse.json({ config }, { status: 200 });
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
