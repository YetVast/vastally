import { NextResponse } from "next/server";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { assertVmvAdmin } from "@/lib/auth/rbac";
import {
  getSafeSessionRevokedMessage,
  VMV_ADMIN_SESSION_EXPIRED,
  VMV_ADMIN_SESSION_REPLACED,
} from "@/lib/auth/vmv-admin-session";
import type { ServerAuthorizationContext } from "@/types/user";

export async function requireVmvAdminApi(): Promise<
  | { ok: true; ctx: ServerAuthorizationContext }
  | { ok: false; response: NextResponse }
> {
  const resolved = await resolveServerAuthContext();
  if (!resolved.context) {
    const code = resolved.sessionRevoked
      ? resolved.revocationReason === VMV_ADMIN_SESSION_REPLACED
        ? "SESSION_REPLACED"
        : resolved.revocationReason === VMV_ADMIN_SESSION_EXPIRED
          ? "SESSION_EXPIRED"
          : "SESSION_REVOKED"
      : "AUTH_REQUIRED";

    return {
      ok: false,
      response: NextResponse.json(
        {
          error: resolved.sessionRevoked
            ? getSafeSessionRevokedMessage(resolved.revocationReason)
            : "Authentication required",
          code,
          sessionRevoked: resolved.sessionRevoked,
          ...(resolved.sessionRevoked
            ? { redirectTo: "/api/auth/signin?returnTo=%2Fvmv-admin" }
            : {}),
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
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
