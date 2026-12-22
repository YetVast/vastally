import { NextRequest, NextResponse } from "next/server";
import {
  exchangeYetVastCode,
  resolveTrustedAppOrigin,
  sanitizeRelativeReturnTo,
} from "@/lib/auth/oauth";
import { resolvePlatformRoleAndUnits } from "@/lib/auth/rbac";
import { OAUTH_COOKIE_NAME, SESSION_COOKIE_NAME, signSessionToken, verifySessionToken } from "@/lib/auth/session";
import { registerActiveVmvAdminSession } from "@/lib/auth/vmv-admin-session";
import crypto from "crypto";

export const dynamic = "force-dynamic";

interface StoredOAuthFlowData {
  state?: unknown;
  codeVerifier?: unknown;
  applicationId?: unknown;
  redirectUri?: unknown;
  appOrigin?: unknown;
  returnTo?: unknown;
}

function timingSafeMatches(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const errorParam = searchParams.get("error");
  const errorDesc = searchParams.get("error_description");

  let origin: string;
  try {
    origin = await resolveTrustedAppOrigin(request.nextUrl.origin);
  } catch (error) {
    return NextResponse.json(
      {
        error: "Invalid application origin during OAuth callback",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 400 },
    );
  }

  const redirectWithError = (message: string) => {
    const response = NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent(message)}`, origin),
    );
    response.cookies.delete(OAUTH_COOKIE_NAME);
    return response;
  };

  if (errorParam) {
    console.error("OAuth provider returned error:", errorParam, errorDesc);
    return redirectWithError(errorDesc || errorParam);
  }

  if (!code || !state) {
    return redirectWithError("Missing authorization code or state");
  }

  // Verify OAuth state and codeVerifier from cookie
  const oauthCookie = request.cookies.get(OAUTH_COOKIE_NAME)?.value;
  if (!oauthCookie) {
    return redirectWithError("OAuth session expired. Please sign in again.");
  }

  let flowData: StoredOAuthFlowData;
  try {
    flowData = JSON.parse(oauthCookie) as StoredOAuthFlowData;
  } catch {
    return redirectWithError("Corrupt OAuth state.");
  }

  if (typeof flowData.state !== "string" || !timingSafeMatches(flowData.state, state)) {
    return redirectWithError("Invalid OAuth state parameter.");
  }

  if (typeof flowData.codeVerifier !== "string" || !flowData.codeVerifier.trim()) {
    return redirectWithError("Missing PKCE verification state. Please sign in again.");
  }

  if (typeof flowData.appOrigin === "string" && flowData.appOrigin !== origin) {
    return redirectWithError("Application origin changed during sign-in. Please try again.");
  }

  // Phase 1: Exchange authorization code with Yet Vast Auth (never touches VMV Firebase).
  let assertion;
  let applicationId: string;
  try {
    const exchanged = await exchangeYetVastCode({
      code,
      codeVerifier: flowData.codeVerifier,
      ...(typeof flowData.redirectUri === "string" ? { redirectUri: flowData.redirectUri } : {}),
      appOrigin: origin,
    });
    assertion = exchanged.assertion;
    applicationId = exchanged.applicationId;
  } catch (error) {
    console.error("Token exchange failed:", error);
    return redirectWithError(error instanceof Error ? error.message : "Authentication failed");
  }

  if (
    typeof flowData.applicationId === "string" &&
    flowData.applicationId !== applicationId
  ) {
    return redirectWithError(
      "Discovered application identity mismatch during callback. Please sign in again.",
    );
  }

  if (!assertion.yvUserId) {
    return redirectWithError("Identity assertion missing canonical user ID.");
  }

  if (assertion.provider !== "google") {
    return redirectWithError("Only Google authentication is supported.");
  }

  // Phase 2: Resolve least-privilege role & optional UnitAdmin assignments.
  // VMV Firebase/Firestore errors are strictly isolated inside resolvePlatformRoleAndUnits().
  const { platformRole, activeAssignments } = await resolvePlatformRoleAndUnits(
    assertion.yvUserId,
    assertion.email ?? null
  );

  // Phase 3: Sign host-bound session token and coordinate single active VMV Admin session
  // strictly through central Yet Vast Auth (zero VMV Firebase dependency).
  const sessionId = crypto.randomBytes(16).toString("hex");
  let sessionToken: string;
  try {
    sessionToken = signSessionToken({
      yvUserId: assertion.yvUserId,
      role: platformRole,
      displayName: assertion.displayName,
      email: assertion.email,
      provider: "google",
      authenticatedAt: assertion.authenticatedAt,
      sessionId,
      assertionJti: assertion.jti,
      authKind: assertion.authKind,
    });
  } catch (error) {
    console.error("Session token creation failed:", error);
    return redirectWithError(error instanceof Error ? error.message : "Authentication failed");
  }

  if (platformRole === "VMV_ADMIN") {
    const signedPayload = verifySessionToken(sessionToken);
    const issuedAt = signedPayload?.iat
      ? new Date(signedPayload.iat * 1000).toISOString()
      : new Date().toISOString();
    const expiresAt = signedPayload?.exp
      ? new Date(signedPayload.exp * 1000).toISOString()
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    try {
      await registerActiveVmvAdminSession({
        sessionId,
        yvUserId: assertion.yvUserId,
        issuedAt,
        expiresAt,
        requestOrigin: origin,
      });
    } catch (error) {
      console.error("VMV Admin exclusive session registration failed:", error);
      return redirectWithError(error instanceof Error ? error.message : "Authentication failed");
    }
  }

  // Phase 4: Issue host-bound session cookie, clear OAuth flow cookie, and redirect.
  const safeReturnTo =
    typeof flowData.returnTo === "string"
      ? sanitizeRelativeReturnTo(flowData.returnTo)
      : null;

  let targetUrl = safeReturnTo || "/";
  if (!safeReturnTo) {
    if (platformRole === "VMV_ADMIN") {
      targetUrl = "/vmv-admin";
    } else if (platformRole === "UNIT_ADMIN" && activeAssignments[0]?.unitId) {
      targetUrl = "/unitadmin";
    }
  }
  const response = NextResponse.redirect(new URL(targetUrl, origin));

  // Set host-bound session cookie (never sets domain=.yetvast.com)
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: sessionToken,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60, // 7 days
  });

  // Clear temporary OAuth flow cookie
  response.cookies.delete(OAUTH_COOKIE_NAME);

  return response;
}
