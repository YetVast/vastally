import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { createVastAllianceAuthClient } from "@/lib/auth/oauth";
import {
  buildCentralGitHubConnectErrorPayload,
  classifyGitHubStorageError,
  DATA_REPO_NAME,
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

  const url = new URL(request.url);
  const requestOrigin = url.origin;
  const forceReconnect = url.searchParams.get("reconnect") === "1";
  const wantsJson = url.searchParams.get("format") === "json";

  try {
    const result = await initiateCentralGitHubStorageConnect({
      adminYvUserId: auth.ctx.userId,
      requestOrigin,
      returnPath: "/vmv-admin",
      reuseExistingIfActive: !forceReconnect,
    });
    const redirectUrl = result.alreadyConnected ? result.returnTo : result.connectUrl;
    if (wantsJson) {
      return NextResponse.json({
        ok: true,
        alreadyConnected: result.alreadyConnected,
        redirectUrl,
      });
    }
    return NextResponse.redirect(redirectUrl);
  } catch (error) {
    const classified = classifyGitHubStorageError(error);
    let applicationId: string | undefined;
    try {
      const { authClient } = createVastAllianceAuthClient({ requestOrigin });
      applicationId = (await authClient.discoverIdentity())?.applicationId;
    } catch {
      applicationId = undefined;
    }
    const payload = buildCentralGitHubConnectErrorPayload(classified, {
      applicationId,
      yvUserId: auth.ctx.userId,
      repoName: DATA_REPO_NAME,
    });
    return NextResponse.json(payload, { status: classified.httpStatus });
  }
}
