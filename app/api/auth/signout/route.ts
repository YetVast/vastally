import { NextRequest, NextResponse } from "next/server";
import { resolveTrustedAppOrigin, sanitizeRelativeReturnTo } from "@/lib/auth/oauth";
import { OAUTH_COOKIE_NAME, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { clearSeekerContextCookie } from "@/lib/auth/seeker-context";

async function handleSignOut(request: NextRequest) {
  let origin: string;
  try {
    origin = await resolveTrustedAppOrigin(request.nextUrl.origin);
  } catch {
    origin = request.nextUrl.origin;
  }

  const returnTo =
    sanitizeRelativeReturnTo(request.nextUrl.searchParams.get("returnTo")) || "/";
  const response = NextResponse.redirect(new URL(returnTo, origin));
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(OAUTH_COOKIE_NAME);
  clearSeekerContextCookie(response);
  return response;
}

export async function POST(request: NextRequest) {
  return handleSignOut(request);
}

export async function GET(request: NextRequest) {
  return handleSignOut(request);
}
