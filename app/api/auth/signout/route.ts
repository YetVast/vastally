import { NextRequest, NextResponse } from "next/server";
import { resolveTrustedAppOrigin, sanitizeRelativeReturnTo } from "@/lib/auth/oauth";
import {
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth/session";
import { revokeSessionById } from "@/lib/auth/revocation";
import { isVmvAdminUserId } from "@/lib/auth/rbac";
import { clearActiveVmvAdminSessionIfMatches } from "@/lib/auth/vmv-admin-session";

async function handleSignOut(request: NextRequest) {
  let origin: string;
  try {
    origin = await resolveTrustedAppOrigin(request.nextUrl.origin);
  } catch {
    origin = request.nextUrl.origin;
  }

  const rawSession = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (rawSession) {
    const parsed = verifySessionToken(rawSession);
    if (parsed?.sessionId) {
      if (isVmvAdminUserId(parsed.yvUserId)) {
        await clearActiveVmvAdminSessionIfMatches(
          parsed.sessionId,
          "user_sign_out",
          origin
        ).catch(() => {});
      }
      await revokeSessionById(
        parsed.sessionId,
        "user_sign_out",
        parsed.yvUserId,
        new Date(parsed.exp * 1000).toISOString()
      ).catch(() => {});
    }
  }

  const returnTo =
    sanitizeRelativeReturnTo(request.nextUrl.searchParams.get("returnTo")) || "/";
  const response = NextResponse.redirect(new URL(returnTo, origin));
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(OAUTH_COOKIE_NAME);
  return response;
}

export async function POST(request: NextRequest) {
  return handleSignOut(request);
}

export async function GET(request: NextRequest) {
  return handleSignOut(request);
}
