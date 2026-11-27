import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { assertAdmin } from "@/lib/auth/rbac";
import { provisionVastAllianceRepository } from "@/lib/github/github-storage-auth";

/**
 * POST /api/github/repository/create
 * Admin-only: Verifies existing `YVSApps_Data_VastAlliance` repository (private & owned)
 * or creates it as a private repository under the connected GitHub account.
 */
export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    assertAdmin(user);
    const result = await provisionVastAllianceRepository();
    return NextResponse.json(
      {
        success: true,
        alreadyExists: result.alreadyExists,
        repository: {
          id: result.repository.id,
          name: result.repository.name,
          fullName: result.repository.full_name,
          private: result.repository.private,
          defaultBranch: result.repository.default_branch,
          owner: result.repository.owner.login,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    const httpStatus = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status: httpStatus });
  }
}
