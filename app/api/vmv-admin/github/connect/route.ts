import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { initiateCentralGitHubStorageConnect } from "@/lib/github/github-storage-auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/vmv-admin/github/connect
 * VMVAdmin-only: Initiates central Yet Vast Auth GitHub storage authorization (`app_delegated`)
 * so VMVAdmin configures the single shared YVSApps_Data_VastMatchesVerse repository for all units.
 */
export async function GET(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const requestOrigin = new URL(request.url).origin;
    const { connectUrl } = await initiateCentralGitHubStorageConnect({
      adminYvUserId: auth.ctx.userId,
      requestOrigin,
      returnPath: "/vmv-admin",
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
