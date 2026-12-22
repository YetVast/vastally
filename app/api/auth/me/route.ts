import { NextRequest, NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";

export async function GET(request: NextRequest) {
  const unitSlug = request.nextUrl.searchParams.get("unitSlug");
  let resolved;
  try {
    resolved = await resolveServerAuthContext(unitSlug ? { unitSlug } : undefined);
  } catch (error) {
    // If the unit lookup failed due to Firestore unavailability, still resolve
    // the underlying Yet Vast Auth session without touching Firestore.
    const fallback = await resolveServerAuthContext({ resolveUnitRoles: false });
    if (!fallback.context) {
      return NextResponse.json(
        {
          authenticated: false,
          user: null,
          sessionRevoked: fallback.sessionRevoked,
          persistenceUnavailable: true,
        },
        { status: 200 }
      );
    }
    return NextResponse.json(
      {
        authenticated: true,
        user: fallback.context.user,
        platformRole: fallback.context.platformRole,
        unitRole: null,
        activeUnitId: null,
        unitSlug: unitSlug ?? null,
        assignedUnitIds: [],
        session: fallback.context.session,
        persistenceUnavailable: true,
        persistenceError: error instanceof Error ? error.message : "Database unavailable.",
      },
      { status: 200 }
    );
  }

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
      ...(resolved.roleLookupUnavailable ? { persistenceUnavailable: true } : {}),
    },
    { status: 200 }
  );
}
