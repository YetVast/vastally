import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { assertAdmin } from "@/lib/auth/rbac";
import {
  GITHUB_OAUTH_STATE_COOKIE,
  exchangeGitHubCode,
  getGitHubUser,
  getVastAllianceRepository,
  storeAdminGitHubConnection,
} from "@/lib/github/github-storage-auth";

/**
 * GET /api/auth/github/callback
 * Admin-only: Exchanges GitHub OAuth code for token, encrypts & persists connection server-side,
 * checks if `YVSApps_Data_VastAlliance` already exists, and redirects to `/admin/settings`.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.redirect(
      new URL("/?auth_error=Please+sign+in+as+administrator+before+connecting+GitHub.", request.url)
    );
  }

  try {
    assertAdmin(user);
  } catch {
    return NextResponse.json({ error: "Forbidden: Administrator privileges required." }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const errorParam = searchParams.get("error");
  const storedState = request.cookies.get(GITHUB_OAUTH_STATE_COOKIE)?.value;

  if (errorParam) {
    return NextResponse.redirect(
      new URL(`/admin/settings?github_error=${encodeURIComponent(errorParam)}`, request.url)
    );
  }

  if (!code || !state || !storedState || state !== storedState) {
    return NextResponse.redirect(
      new URL("/admin/settings?github_error=invalid_github_state", request.url)
    );
  }

  try {
    const token = await exchangeGitHubCode(code, request);
    const githubUser = await getGitHubUser(token);
    const existingRepo = await getVastAllianceRepository(githubUser.login, token);

    await storeAdminGitHubConnection({
      yvUserId: user.yvUserId,
      token,
      githubUser,
      repo: existingRepo,
    });

    const response = NextResponse.redirect(
      new URL("/admin/settings?github=connected", request.url)
    );
    response.cookies.delete(GITHUB_OAUTH_STATE_COOKIE);
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub authorization failed";
    return NextResponse.redirect(
      new URL(`/admin/settings?github_error=${encodeURIComponent(message)}`, request.url)
    );
  }
}
