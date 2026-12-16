import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import {
  classifyGitHubStorageError,
  initiateCentralGitHubStorageConnect,
} from "@/lib/github/github-storage-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/vmv-admin/github/connect
 * VMVAdmin-only: Reuses an already-active central Yet Vast Auth GitHub storage grant
 * (unless `reconnect=1` is supplied), or initiates central Yet Vast Auth consent (`app_delegated`)
 * for the shared YVSApps_Data_VastMatchesVerse repository.
 */
export async function GET(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const requestOrigin = url.origin;
    const forceReconnect = url.searchParams.get("reconnect") === "1";
    const result = await initiateCentralGitHubStorageConnect({
      adminYvUserId: auth.ctx.userId,
      requestOrigin,
      returnPath: "/vmv-admin",
      reuseExistingIfActive: !forceReconnect,
    });
    if (result.alreadyConnected) {
      return NextResponse.redirect(result.returnTo);
    }
    return NextResponse.redirect(result.connectUrl);
  } catch (error) {
    const classified = classifyGitHubStorageError(error);
    return NextResponse.json(
      {
        error: classified.message,
        code: classified.errorCode,
        category: classified.category,
        ...(classified.category === "APPLICATION_NOT_AUTHORIZED"
          ? {
              details:
                "Yet Vast Auth must authorize this application for app_delegated GitHub storage access (githubStoragePolicy.enabled = true, allowedRepoPatterns = [\"YVSApps_Data_VastMatchesVerse\"]). This is an application-level configuration in Yet Vast Auth, not an unlinked user GitHub account.",
            }
          : {}),
      },
      { status: classified.httpStatus },
    );
  }
}
