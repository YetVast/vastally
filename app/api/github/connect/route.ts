import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { assertAdmin } from "@/lib/auth/rbac";
import { initiateCentralGitHubStorageConnect } from "@/lib/github/github-storage-auth";

/**
 * GET /api/github/connect
 * Admin-only: Initiates central Yet Vast Auth GitHub storage authorization (`app_delegated`)
 * so an authorized administrator can connect their GitHub account to provision
 * and manage `YVSApps_Data_VastAlliance` without VastAlliance owning GitHub OAuth credentials.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    assertAdmin(user);
    const requestOrigin = new URL(request.url).origin;
    const { connectUrl } = await initiateCentralGitHubStorageConnect({
      adminYvUserId: user.yvUserId,
      requestOrigin,
    });
    return NextResponse.redirect(connectUrl);
  } catch (error) {
    const status =
      (error as { httpStatus?: number; status?: number }).httpStatus ||
      (error as { status?: number }).status ||
      500;
    return NextResponse.json({ error: (error as Error).message }, { status });
  }
}
