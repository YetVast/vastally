import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";

export async function GET(request: NextRequest) {
  const unitSlug = request.nextUrl.searchParams.get("unitSlug");
  const resolved = await resolveServerAuthContext(
    unitSlug ? { unitSlug } : undefined
  );

  if (!resolved.context) {
    return NextResponse.json(
      {
        authenticated: false,
        user: null,
        sessionRevoked: resolved.sessionRevoked,
      },
      { status: 200 }
    );
  }

  return NextResponse.json(
    {
      authenticated: true,
      user: resolved.context.user,
      platformRole: resolved.context.platformRole,
      unitRole: resolved.context.unitRole,
      activeUnitId: resolved.context.activeUnitId,
      unitSlug: resolved.context.unitSlug,
      assignedUnitIds: resolved.context.assignedUnitIds,
      session: resolved.context.session,
    },
    { status: 200 }
  );
}
