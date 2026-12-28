import crypto from "crypto";
import { isAuthError } from "@yetvast/auth";
import { NextRequest, NextResponse } from "next/server";
import { json } from "@/lib/api/responses";
import { resolveUserRole } from "@/lib/auth/admin-identity";
import { exchangeYetVastCode, resolveAppOrigin, sanitizeRelativeReturnTo } from "@/lib/auth/oauth";
import { verifyOAuthFlow } from "@/lib/auth/oauth-flow";
import { OAUTH_COOKIE_NAME, SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/session";
import { secureEquals } from "@/lib/auth/signed-token";

export const dynamic = "force-dynamic";

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Finishes Google sign-in: checks the attempt, exchanges the code and starts this app's session. */
export async function GET(request: NextRequest) {
  let origin: string;
  try {
    origin = resolveAppOrigin(request.nextUrl.origin);
  } catch (error) {
    console.error("OAuth callback reached an unapproved origin:", error);
    return json({ error: "Invalid application origin during OAuth callback" }, 400);
  }

  const redirectWithError = (message: string) => {
    const response = NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent(message)}`, origin)
    );
    response.cookies.delete(OAUTH_COOKIE_NAME);
    return response;
  };

  const { searchParams } = request.nextUrl;
  const providerError = searchParams.get("error");
  if (providerError) {
    const description = searchParams.get("error_description");
    console.error("OAuth provider returned error:", providerError, description);
    return redirectWithError(description || providerError);
  }
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (!code || !state) return redirectWithError("Missing authorization code or state");

  const flowCookie = request.cookies.get(OAUTH_COOKIE_NAME)?.value;
  if (!flowCookie) return redirectWithError("OAuth session expired. Please sign in again.");
  const flow = verifyOAuthFlow(flowCookie);
  if (!flow) return redirectWithError("Invalid or expired sign-in attempt. Please sign in again.");
  if (!secureEquals(flow.state, state)) return redirectWithError("Invalid OAuth state parameter.");
  if (flow.appOrigin !== origin) {
    return redirectWithError("Application origin changed during sign-in. Please try again.");
  }

  try {
    const { assertion, applicationId } = await exchangeYetVastCode({
      code,
      codeVerifier: flow.codeVerifier,
      redirectUri: flow.redirectUri,
      appOrigin: origin,
    });
    if (flow.applicationId !== applicationId) {
      return redirectWithError(
        "Discovered application identity mismatch during callback. Please sign in again."
      );
    }
    if (!assertion.yvUserId) {
      return redirectWithError("Identity assertion missing canonical user ID.");
    }
    if (assertion.provider !== "google") {
      return redirectWithError("Only Google authentication is supported.");
    }

    // Unit roles are looked up later, when they are needed, so signing in never depends on the
    // database.
    const role = resolveUserRole(assertion.yvUserId);
    const returnTo =
      sanitizeRelativeReturnTo(flow.returnTo) ?? (role === "VMV_ADMIN" ? "/vmv-admin" : "/");
    const response = NextResponse.redirect(new URL(returnTo, origin));
    // No `domain`, so the cookie stays on this host only.
    response.cookies.set({
      name: SESSION_COOKIE_NAME,
      value: signSessionToken(
        {
          yvUserId: assertion.yvUserId,
          role,
          displayName: assertion.displayName,
          email: assertion.email,
          emailVerified: assertion.emailVerified === true,
          provider: "google",
          authenticatedAt: assertion.authenticatedAt,
          assertionJti: assertion.jti,
          authKind: assertion.authKind,
        },
        SESSION_TTL_SECONDS
      ),
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    response.cookies.delete(OAUTH_COOKIE_NAME);
    return response;
  } catch (error) {
    console.error("Token exchange failed:", error);
    return redirectWithError(
      isAuthError(error) ? error.safeMessage : "Authentication failed. Please sign in again."
    );
  }
}
