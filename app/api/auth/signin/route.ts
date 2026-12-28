import { isAuthError } from "@yetvast/auth";
import { NextRequest, NextResponse } from "next/server";
import { errorResponse, json } from "@/lib/api/responses";
import { initiateYetVastGoogleLogin, sanitizeRelativeReturnTo } from "@/lib/auth/oauth";
import { OAUTH_FLOW_TTL_SECONDS, signOAuthFlow } from "@/lib/auth/oauth-flow";
import { OAUTH_COOKIE_NAME } from "@/lib/auth/session";
import { HttpError } from "@/lib/errors";
import { getClientIp } from "@/lib/utils/client-ip";
import { limitRequests } from "@/lib/utils/rate-limit";

export const dynamic = "force-dynamic";

/** Starts Google sign-in through Yet Vast Auth and remembers the attempt in a short-lived cookie. */
export async function GET(request: NextRequest) {
  const requestOrigin = request.nextUrl.origin;
  const returnTo = sanitizeRelativeReturnTo(request.nextUrl.searchParams.get("returnTo"));

  try {
    const visitorIp = getClientIp(request.headers);
    if (visitorIp) limitRequests("signIn", visitorIp);
    const { authorizeUrl, state, codeVerifier, applicationId, redirectUri, appOrigin } =
      await initiateYetVastGoogleLogin({ requestOrigin });
    const response = NextResponse.redirect(authorizeUrl, 302);
    response.cookies.set({
      name: OAUTH_COOKIE_NAME,
      value: signOAuthFlow({
        state,
        codeVerifier,
        applicationId,
        redirectUri,
        appOrigin,
        ...(returnTo ? { returnTo } : {}),
      }),
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: OAUTH_FLOW_TTL_SECONDS,
    });
    return response;
  } catch (error) {
    if (error instanceof HttpError) return errorResponse(error);
    console.error("Sign-in initiation failed:", { requestOrigin, error });
    const known = isAuthError(error) ? error : null;
    const status = known && known.httpStatus >= 400 && known.httpStatus < 600 ? known.httpStatus : 500;
    return json(
      {
        error: "Failed to initiate sign-in",
        code: known?.code ?? "SIGNIN_INITIATION_FAILED",
        safeMessage: known?.safeMessage ?? "Failed to initiate authentication.",
      },
      status
    );
  }
}
