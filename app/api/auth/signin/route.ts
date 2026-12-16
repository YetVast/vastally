import { isAuthError } from "@yetvast/auth";
import { NextRequest, NextResponse } from "next/server";
import {
  getAuthServerOrigin,
  initiateYetVastGoogleLogin,
  sanitizeRelativeReturnTo,
} from "@/lib/auth/oauth";
import { OAUTH_COOKIE_NAME } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const requestOrigin = request.nextUrl.origin;
  const returnTo = sanitizeRelativeReturnTo(request.nextUrl.searchParams.get("returnTo"));

  try {
    const redirectResult = await initiateYetVastGoogleLogin({ requestOrigin });

    const flowData = JSON.stringify({
      state: redirectResult.state,
      codeVerifier: redirectResult.codeVerifier,
      applicationId: redirectResult.applicationId,
      redirectUri: redirectResult.redirectUri,
      appOrigin: redirectResult.appOrigin,
      ...(returnTo ? { returnTo } : {}),
    });

    const response = NextResponse.redirect(redirectResult.authorizeUrl, 302);

    response.cookies.set({
      name: OAUTH_COOKIE_NAME,
      value: flowData,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600, // 10 minutes
    });

    return response;
  } catch (error) {
    const status =
      isAuthError(error) && error.httpStatus >= 400 && error.httpStatus < 600
        ? error.httpStatus
        : 500;
    const code = isAuthError(error) ? error.code : "SIGNIN_INITIATION_FAILED";
    const safeMessage = isAuthError(error)
      ? error.safeMessage
      : "Failed to initiate authentication.";
    const details = error instanceof Error ? error.message : String(error);

    console.error("Sign-in initiation failed:", {
      code,
      status,
      requestOrigin,
      details,
    });

    return NextResponse.json(
      {
        error: "Failed to initiate sign-in",
        code,
        safeMessage,
        details,
        diagnostics: {
          requestOrigin,
          authServerOrigin: getAuthServerOrigin(),
          callbackPath: "/api/auth/callback",
        },
      },
      { status },
    );
  }
}
