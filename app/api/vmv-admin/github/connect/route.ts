import { NextRequest, NextResponse } from "next/server";
import { requireVmvAdminApi } from "@/lib/api/vmv-auth";
import { discoverVmvIdentity } from "@/lib/auth/oauth";

export const dynamic = "force-dynamic";

/**
 * GET /api/vmv-admin/github/connect
 * VMV uses Yet Vast-Owned central PAT storage managed by Yet Vast Auth.
 * Interactive GitHub OAuth account connections are not used or required.
 */
export async function GET(request: NextRequest) {
  const auth = await requireVmvAdminApi();
  if (!auth.ok) return auth.response;

  const requestOrigin = new URL(request.url).origin;
  let applicationId: string | undefined;
  try {
    applicationId = (await discoverVmvIdentity({ requestOrigin })).identity.applicationId;
  } catch {
    applicationId = undefined;
  }

  return NextResponse.json(
    {
      error:
        "VMV uses Yet Vast-Owned central storage managed by Yet Vast Auth. Individual GitHub account connections are not required.",
      code: "CENTRAL_PAT_MODE_ACTIVE",
      category: "CONFIGURATION_ERROR",
      ...(applicationId ? { applicationId } : {}),
      remediation:
        "Verify YETVAST_AUTH_CLIENT_SECRET on VMV and the central storage assignment in Yet Vast Auth Admin.",
    },
    { status: 409 },
  );
}
