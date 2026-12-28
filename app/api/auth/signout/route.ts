import { NextRequest, NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/auth/csrf";
import { resolveAppOrigin, sanitizeRelativeReturnTo } from "@/lib/auth/oauth";
import { clearSeekerContextCookie } from "@/lib/auth/seeker-context";
import { OAUTH_COOKIE_NAME, SESSION_COOKIE_NAME } from "@/lib/auth/session";

/** Ends this app's session. A link on another website only leads home; it cannot sign anyone out. */
function signOut(request: NextRequest): NextResponse {
  let origin: string;
  try {
    origin = resolveAppOrigin(request.nextUrl.origin);
  } catch {
    origin = request.nextUrl.origin;
  }
  const returnTo = sanitizeRelativeReturnTo(request.nextUrl.searchParams.get("returnTo")) || "/";
  const response = NextResponse.redirect(new URL(returnTo, origin), 303);
  try {
    assertSameOriginMutation(request);
  } catch {
    return response;
  }
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(OAUTH_COOKIE_NAME);
  clearSeekerContextCookie(response);
  return response;
}

export async function GET(request: NextRequest) {
  return signOut(request);
}

export async function POST(request: NextRequest) {
  return signOut(request);
}
