import { NextRequest, NextResponse } from "next/server";
import { resolveAppOrigin } from "@/lib/auth/oauth";
import { OAUTH_COOKIE_NAME, SESSION_COOKIE_NAME } from "@/lib/auth/session";

function handleSignOut(request: NextRequest) {
  let origin: string;
  try {
    origin = resolveAppOrigin(request.nextUrl.origin);
  } catch {
    origin = request.nextUrl.origin;
  }
  const response = NextResponse.redirect(new URL("/", origin));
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
