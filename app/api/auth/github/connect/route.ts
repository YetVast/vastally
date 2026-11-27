import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { assertAdmin } from "@/lib/auth/rbac";
import {
  GITHUB_OAUTH_STATE_COOKIE,
  buildGitHubAuthUrl,
  generateOAuthState,
} from "@/lib/github/github-storage-auth";

/**
 * GET /api/auth/github/connect
 * Admin-only: Initiates GitHub OAuth flow (`repo` scope) to connect the administrator's
 * GitHub account for provisioning and managing `YVSApps_Data_VastAlliance`.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    assertAdmin(user);
    const state = generateOAuthState();
    const authUrl = buildGitHubAuthUrl(state, request);

    const response = NextResponse.redirect(authUrl);
    response.cookies.set(GITHUB_OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 600,
      path: "/",
    });

    return response;
  } catch (error) {
    const status = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
