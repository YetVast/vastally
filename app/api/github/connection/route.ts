import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { assertAdmin } from "@/lib/auth/rbac";
import {
  checkGitHubConnectionStatus,
  disconnectAdminGitHub,
} from "@/lib/github/github-storage-auth";

/**
 * GET /api/github/connection
 * Admin-only: Verifies connected GitHub account and `YVSApps_Data_VastAlliance` repository status.
 * Never exposes tokens.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    assertAdmin(user);
    const status = await checkGitHubConnectionStatus();
    return NextResponse.json(status, { status: 200 });
  } catch (error) {
    const httpStatus = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status: httpStatus });
  }
}

/**
 * DELETE /api/github/connection
 * Admin-only: Disconnects the stored GitHub OAuth connection.
 */
export async function DELETE() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    assertAdmin(user);
    await disconnectAdminGitHub();
    return NextResponse.json({ disconnected: true }, { status: 200 });
  } catch (error) {
    const httpStatus = (error as { status?: number }).status || 500;
    return NextResponse.json({ error: (error as Error).message }, { status: httpStatus });
  }
}
