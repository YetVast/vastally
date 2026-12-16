import { NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { assertVmvAdmin } from "@/lib/auth/rbac";
import type { ServerAuthorizationContext } from "@/types/user";

export async function requireVmvAdminApi(): Promise<
  | { ok: true; ctx: ServerAuthorizationContext }
  | { ok: false; response: NextResponse }
> {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: resolved.sessionRevoked
            ? "Session expired or revoked. Please sign in again."
            : "Authentication required",
        },
        { status: 401 }
      ),
    };
  }

  try {
    assertVmvAdmin(resolved.context);
    return { ok: true, ctx: resolved.context };
  } catch (error) {
    const status = (error as { status?: number }).status || 403;
    return {
      ok: false,
      response: NextResponse.json({ error: (error as Error).message }, { status }),
    };
  }
}
